import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, QrCode, Loader2 } from 'lucide-react';
import { ConnectionCard } from '@/components/ConnectionCard';
import { toast } from 'sonner';
import { bridgesApi } from '@/api/bridges';
import { useAuthStore } from '@/stores/authStore';
import { QRCodeSVG } from 'qrcode.react';

const platformNames = {
  whatsapp: 'WhatsApp',
  linkedin: 'LinkedIn',
  signal: 'Signal',
  email: 'Email',
};

// Define Connection type locally or import if shared properly, 
// matching what checking Status returns + UI needs
interface ConnectionState {
  platform: 'whatsapp' | 'linkedin' | 'signal' | 'email';
  status: 'connected' | 'disconnected' | 'syncing';
  lastSync: string | null;
  contactCount: number;
}

export default function Connections() {
  const [connections, setConnections] = useState<ConnectionState[]>([
    { platform: 'whatsapp', status: 'disconnected', lastSync: null, contactCount: 0 },
    { platform: 'signal', status: 'disconnected', lastSync: null, contactCount: 0 },
    { platform: 'linkedin', status: 'disconnected', lastSync: null, contactCount: 0 },
    { platform: 'email', status: 'disconnected', lastSync: null, contactCount: 0 }
  ]);
  const [connectingPlatform, setConnectingPlatform] = useState<string | null>(null);
  const [qrCodeData, setQrCodeData] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [showPhoneInput, setShowPhoneInput] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [loginId, setLoginId] = useState<string | null>(null);
  const [stepId, setStepId] = useState<string | null>(null);
  const [syncingPlatform, setSyncingPlatform] = useState<string | null>(null);

  // Fetch real status on mount and periodically
  useEffect(() => {
    fetchStatus();

    // Refresh status every 30 seconds
    const interval = setInterval(() => {
      fetchStatus();
    }, 30000);

    return () => clearInterval(interval);
  }, []);

  const fetchStatus = async () => {
    try {
      const status = await bridgesApi.getStatus();
      // Backend now returns: { whatsapp: { connected: bool, contact_count: int }, ... }

      setConnections(prev => prev.map(c => {
        const platformStatus = status[c.platform as keyof typeof status];
        return {
          ...c,
          status: platformStatus?.connected ? 'connected' : 'disconnected',
          contactCount: platformStatus?.contact_count || 0,
        };
      }));
    } catch (error) {
      console.error("Failed to fetch connection status", error);
    }
  };

  // Manual sync contacts for a platform
  const handleSyncContacts = async (platform: string) => {
    setSyncingPlatform(platform);
    try {
      const syncResp = await bridgesApi.sync(platform);

      setConnections(prev => prev.map(c =>
        c.platform === platform
          ? { ...c, contactCount: syncResp.synced_count, lastSync: 'Just now' }
          : c
      ));

      toast.success(`Synced ${syncResp.synced_count} contacts from ${platform}`);

      // Refresh status to get updated counts
      await fetchStatus();
    } catch (error) {
      console.error(`Sync failed for ${platform}:`, error);
      toast.error(`Failed to sync contacts from ${platform}`);
    } finally {
      setSyncingPlatform(null);
    }
  };

  // WebSocket for QR updates
  useEffect(() => {
    if (!connectingPlatform || !qrCodeData) return;

    // Auth token needed for WS
    const token = useAuthStore.getState().accessToken;
    if (!token) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Remove /api/v1 from path if it exists, logic depends on proxy. 
    // Our WS is at /ws/bridges/... -> proxied to backend:8000/ws/bridges...
    // Current VITE_API_URL is https://knudge-api.finbyz.tech
    // So WS URL should be wss://knudge-api.finbyz.tech/ws/bridges/...
    const wsUrl = `${import.meta.env.VITE_API_URL.replace('http', 'ws')}/ws/bridges/${connectingPlatform}/login?token=${token}`;

    console.log("Connecting to WS:", wsUrl);
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      console.log("WS Connected");
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'refresh_needed') {
        console.log("WS: Refresh needed");
        // Auto-refresh the code
        handleConnect(connectingPlatform);
      } else if (data.type === 'success') {
        console.log("WS: Login successful");
        handleScanComplete();
      }
    };

    ws.onerror = (e) => {
      console.error("WS Error", e);
    };

    return () => {
      ws.close();
    };
  }, [connectingPlatform, qrCodeData]); // Re-connect if platform changes, but handleConnect updates qrCodeData so be careful of loops.
  // Actually, we only want to connect once per session.
  // If handleConnect updates qrCodeData, this effect re-runs?
  // Yes. If we re-run, we close and re-open. That's fine for this "polling" implementation.
  // Ideally refactor to stable connection but this works.

  // Background wait for login completion
  const waitForLoginCompletion = async (platform: string, loginId: string, stepId: string) => {
    try {
      console.log("Starting background wait for login completion...", { loginId, stepId });
      const stepResponse = await bridgesApi.waitForLoginStep(platform, loginId, stepId);
      console.log("Step response:", stepResponse);

      if (stepResponse.status === 'success') {
        // Login completed! Now sync contacts
        toast.success("Login successful! Syncing contacts...");

        try {
          const syncResp = await bridgesApi.sync(platform);
          toast.success(`Connected! Synced ${syncResp.synced_count} contacts.`);

          setConnections(prev => prev.map(c =>
            c.platform === platform
              ? { ...c, status: 'connected', contactCount: syncResp.synced_count, lastSync: 'Just now' }
              : c
          ));
        } catch (syncError: any) {
          console.error("Sync failed after login:", syncError);
          // Login worked but sync failed - still mark as connected
          setConnections(prev => prev.map(c =>
            c.platform === platform
              ? { ...c, status: 'connected', lastSync: 'Just now' }
              : c
          ));
        }

        // Close the modal
        setConnectingPlatform(null);
        setQrCodeData(null);
        setPairingCode(null);
        setLoginId(null);
        setStepId(null);
      } else if (stepResponse.qr_code) {
        // New QR code received (refresh)
        console.log("Received new QR code, updating...");
        setQrCodeData(stepResponse.qr_code);
        if (stepResponse.login_id) setLoginId(stepResponse.login_id);
        if (stepResponse.step_id) setStepId(stepResponse.step_id);
        // Continue waiting with new IDs
        if (stepResponse.login_id && stepResponse.step_id) {
          waitForLoginCompletion(platform, stepResponse.login_id, stepResponse.step_id);
        }
      } else {
        console.error("Unexpected step response:", stepResponse);
        toast.error(stepResponse.message || "Login failed. Please try again.");
        setConnectingPlatform(null);
        setQrCodeData(null);
      }
    } catch (error: any) {
      console.error("Wait for login failed:", error);
      // Don't show error if modal was closed (user cancelled)
      if (connectingPlatform === platform) {
        toast.error(error.message || "Login timed out. Please try again.");
        setConnectingPlatform(null);
        setQrCodeData(null);
      }
    }
  };

  const handleConnect = async (platform: string, phone?: string) => {
    // If refreshing (already set), don't wipe state immediately to prevent flicker
    if (connectingPlatform !== platform) {
      setConnectingPlatform(platform);
      setQrCodeData(null);
      setPairingCode(null);
    }

    if (platform === 'whatsapp' || platform === 'signal') {
      setIsLoading(true);
      try {
        const response = await bridgesApi.login(platform, phone);
        if (response.qr_code) {
          setQrCodeData(response.qr_code);
          setPairingCode(null);
          setShowPhoneInput(false);

          // Store login session IDs
          const newLoginId = response.login_id;
          const newStepId = response.step_id;
          if (newLoginId) setLoginId(newLoginId);
          if (newStepId) setStepId(newStepId);

          // IMMEDIATELY start waiting for login completion in background
          // This will automatically complete when user scans the QR
          if (newLoginId && newStepId) {
            waitForLoginCompletion(platform, newLoginId, newStepId);
          }
        } else if (response.pairing_code) {
          setPairingCode(response.pairing_code);
          setQrCodeData(null);
          setShowPhoneInput(false);

          // Store login session IDs
          const newLoginId = response.login_id;
          const newStepId = response.step_id;
          if (newLoginId) setLoginId(newLoginId);
          if (newStepId) setStepId(newStepId);

          // Start waiting for pairing completion
          if (newLoginId && newStepId) {
            waitForLoginCompletion(platform, newLoginId, newStepId);
          }
        } else {
          if (!qrCodeData && !pairingCode) {
            toast.error(`Failed to get login code for ${platformNames[platform as keyof typeof platformNames]}`);
            setConnectingPlatform(null);
          }
        }
      } catch (error: any) {
        console.error(`${platform} login error:`, error);
        toast.error(error.message || `Failed to initiate ${platform} login`);
        if (!phone) setConnectingPlatform(null);
      } finally {
        setIsLoading(false);
      }
    } else {
      // Fallback for non-QR platforms (not implemented yet)
      setIsLoading(false);
      toast.info(`${platformNames[platform as keyof typeof platformNames]} integration coming soon.`);
      setConnectingPlatform(null);
    }
  };

  const handleCloseModal = () => {
    setConnectingPlatform(null);
    setQrCodeData(null);
    setPairingCode(null);
    setShowPhoneInput(false);
    setPhoneNumber('');
    setLoginId(null);
    setStepId(null);
  };

  const handleScanComplete = async () => {
    // The background waitForLoginCompletion handles everything automatically
    // This button now just provides feedback that they should wait
    if (!connectingPlatform || !loginId || !stepId) {
      toast.info("Waiting for scan... The connection will complete automatically.");
      return;
    }

    // If background wait is still running, just show info
    toast.info("Waiting for confirmation from WhatsApp... This may take a moment.");
  };

  const handleDisconnect = async (platform: string) => {
    try {
      await bridgesApi.logout(platform);
      setConnections(prev => prev.map(c =>
        c.platform === platform 
          ? { ...c, status: 'disconnected', contactCount: 0, lastSync: null }
          : c
      ));
      toast.success(`${platformNames[platform as keyof typeof platformNames]} disconnected.`);
    } catch (error) {
      console.error("Logout failed:", error);
      toast.error("Failed to disconnect.");
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="flex items-center justify-center px-4 h-16">
          <span className="font-semibold text-foreground">Connections</span>
        </div>
      </header>

      <main className="px-4 py-6 space-y-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <p className="text-muted-foreground mb-4">
            Connect your messaging platforms to let Knudge sync your conversations and draft personalized messages.
          </p>
        </motion.div>

        {connections.map((connection, index) => (
          <motion.div
            key={connection.platform}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: index * 0.1 }}
          >
            <ConnectionCard
              connection={connection}
              onConnect={() => handleConnect(connection.platform)}
              onDisconnect={() => handleDisconnect(connection.platform)}
              onSync={() => handleSyncContacts(connection.platform)}
              isSyncing={syncingPlatform === connection.platform}
            />
          </motion.div>
        ))}
      </main>

      {/* QR Code Modal */}
      <AnimatePresence>
        {connectingPlatform && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-foreground/20 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={handleCloseModal}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-card rounded-3xl shadow-elevated p-6 w-full max-w-sm"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-semibold text-foreground">
                  Connect {platformNames[connectingPlatform as keyof typeof platformNames]}
                </h3>
                <button
                  onClick={handleCloseModal}
                  className="h-8 w-8 rounded-full bg-muted flex items-center justify-center hover:bg-muted/80 transition-colors"
                >
                  <X className="h-4 w-4 text-muted-foreground" />
                </button>
              </div>

              <div className="flex flex-col items-center justify-center mb-6">
                {isLoading ? (
                  <div className="flex flex-col items-center space-y-2">
                    <Loader2 className="h-12 w-12 animate-spin text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Generating code...</span>
                  </div>
                ) : pairingCode ? (
                  <div className="flex flex-col items-center space-y-4">
                    <div className="bg-muted p-6 rounded-xl text-center">
                      <p className="text-sm text-muted-foreground mb-2">Enter this code on your phone</p>
                      <div className="text-3xl font-mono font-bold tracking-wider text-primary">
                        {pairingCode}
                      </div>
                    </div>
                    <button
                      onClick={() => { setPairingCode(null); setShowPhoneInput(true); }}
                      className="text-xs text-muted-foreground underline hover:text-primary transition-colors"
                    >
                      Try different number
                    </button>
                  </div>
                ) : showPhoneInput ? (
                  <div className="flex flex-col items-center space-y-4 w-full">
                    <input
                      type="text"
                      placeholder="e.g. +1234567890"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full h-11 px-4 rounded-xl bg-muted/50 border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                    <button
                      onClick={() => handleConnect(connectingPlatform!, phoneNumber)}
                      disabled={!phoneNumber || isLoading}
                      className="w-full py-2 rounded-xl bg-primary text-primary-foreground font-medium disabled:opacity-50"
                    >
                      {isLoading ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : "Get Pairing Code"}
                    </button>
                    <button
                      onClick={() => setShowPhoneInput(false)}
                      className="text-sm text-primary underline"
                    >
                      Use QR Code instead
                    </button>
                  </div>
                ) : qrCodeData ? (
                  <div className="flex flex-col items-center space-y-4">
                    <div className="bg-white p-4 rounded-xl shadow-inner border-2 border-dashed border-border relative">
                      <QRCodeSVG
                        value={qrCodeData}
                        size={256}
                        level={"L"}
                        includeMargin={false}
                        className="w-64 h-64"
                      />
                      {/* Overlay to indicate expiry if we wanted, but button is enough */}
                    </div>
                    <div className="flex gap-4">
                      <button
                        onClick={() => handleConnect(connectingPlatform!)}
                        className="text-xs text-muted-foreground underline hover:text-primary transition-colors"
                      >
                        Refresh Code
                      </button>
                      <button
                        onClick={() => {
                          setShowPhoneInput(true);
                          setQrCodeData(null); // Clear QR to stop WS updates
                        }}
                        className="text-xs text-primary underline hover:text-primary/80 transition-colors"
                      >
                        Link with Phone Number
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center space-y-2">
                    <p className="text-destructive">Failed to load login option</p>
                    <button
                      onClick={() => handleConnect(connectingPlatform!)}
                      className="text-sm text-primary underline"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>

              {!showPhoneInput && !pairingCode && (
                <p className="text-sm text-muted-foreground text-center mb-6">
                  Scan this QR code with {platformNames[connectingPlatform as keyof typeof platformNames]} on your phone. The connection will complete automatically.
                </p>
              )}

              <button
                onClick={handleCloseModal}
                className="w-full py-3 rounded-xl bg-muted text-muted-foreground font-medium flex items-center justify-center gap-2"
              >
                Cancel
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
