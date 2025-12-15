import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, ChevronDown, Plus, X, Calendar, Sparkles, MessageSquare, Clock, Rss, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ContactItem } from '@/components/ContactItem';
import { Avatar } from '@/components/Avatar';
import { PlatformBadge } from '@/components/PlatformBadge';
import { contactsApi, Contact, Circle } from '@/api/contacts';
import { toast } from 'sonner';

export default function Contacts() {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);

  // Real data state
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [contactsData, circlesData] = await Promise.all([
        contactsApi.getContacts(),
        contactsApi.getCircles()
      ]);
      setContacts(contactsData);
      setCircles(circlesData);
    } catch (error) {
      console.error("Failed to load contacts:", error);
      toast.error("Failed to load contacts.");
    } finally {
      setLoading(false);
    }
  };

  const filterOptions = ['All', ...circles.map(c => c.name)];

  const filteredContacts = contacts.filter((contact) => {
    const matchesSearch = contact.name.toLowerCase().includes(searchQuery.toLowerCase());

    if (activeFilter === 'All') return matchesSearch;

    const activeCircle = circles.find(c => c.name === activeFilter);
    const matchesCircle = activeCircle ? contact.circle_id === activeCircle.id : false;

    return matchesSearch && matchesCircle;
  });

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="flex items-center justify-between px-4 h-16">
          <Link to="/" className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors">
            <ChevronDown className="h-5 w-5 rotate-90" />
            <span className="text-sm font-medium">Back</span>
          </Link>
          <h1 className="font-semibold text-foreground">Contacts</h1>
          <Button size="icon" variant="ghost">
            <Plus className="h-5 w-5" />
          </Button>
        </div>

        {/* Search & Filter */}
        <div className="px-4 pb-4 space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search contacts..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-card border border-border focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            {filterOptions.map((filter) => (
              <button
                key={filter}
                onClick={() => setActiveFilter(filter)}
                className={`px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${activeFilter === filter
                  ? 'bg-foreground text-background'
                  : 'bg-card border border-border text-muted-foreground hover:bg-muted'
                  }`}
              >
                {filter}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Contact List */}
      <main className="flex-1 overflow-y-auto">
        <div className="divide-y divide-border/50">
          {filteredContacts.length > 0 ? (
            filteredContacts.map((contact) => (
              <ContactItem
                key={contact.id}
                contact={contact as any}
                onClick={() => setSelectedContact(contact)}
              />
            ))
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center px-4">
              <p className="text-muted-foreground">No contacts found.</p>
              {activeFilter !== 'All' && <Button variant="link" onClick={() => setActiveFilter('All')}>Clear filter</Button>}
            </div>
          )}
        </div>
      </main>

      {/* Contact Detail Modal */}
      <AnimatePresence>
        {selectedContact && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-foreground/20 backdrop-blur-sm overflow-y-auto"
            onClick={() => setSelectedContact(null)}
          >
            <motion.div
              initial={{ y: -50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -50, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-card rounded-3xl shadow-elevated w-full max-w-lg mx-auto mt-[5vh] mb-24 overflow-hidden relative"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close button */}
              <button
                onClick={() => setSelectedContact(null)}
                className="absolute top-4 right-4 h-8 w-8 rounded-full bg-muted flex items-center justify-center z-10"
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>

              {/* Content */}
              <div className="px-6 py-6">
                {/* Header */}
                <div className="flex flex-col items-center text-center mb-6">
                  <Avatar initials={selectedContact.avatar || selectedContact.name.substring(0, 2)} size="xl" />
                  <h2 className="text-xl font-bold text-foreground mt-4">{selectedContact.name}</h2>
                  <p className="text-muted-foreground">
                    {selectedContact.linkedin_url && `via LinkedIn`}
                    {/* Fallback for title/company since not in API yet */}
                    {!selectedContact.linkedin_url && (selectedContact.email || selectedContact.phone)}
                  </p>
                  
                  {/* Platforms */}
                  <div className="flex items-center gap-2 mt-4">
                    {selectedContact.bridge_map ? (
                      Object.keys(selectedContact.bridge_map).map(p => (
                        <PlatformBadge key={p} platform={p as any} size="md" showLabel />
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">No connected platforms</span>
                    )}
                  </div>
                </div>

                {/* AI Summary (Mock) */}
                <div className="bg-primary/5 rounded-2xl p-4 mb-4 border border-primary/10">
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    <span className="text-sm font-medium text-primary">AI Summary</span>
                  </div>
                  <p className="text-sm text-foreground">
                    Regular contact with moderate engagement. Last interaction was positive. Good candidate for collaborative opportunities.
                  </p>
                </div>

                {/* Last Contact */}
                <div className="bg-muted/50 rounded-2xl p-4 mb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Last contacted</span>
                    <span className="text-sm font-medium text-foreground">{selectedContact.last_contacted_at || 'Never'}</span>
                  </div>
                </div>

                {/* Recent Conversations - Timeline style */}
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <MessageSquare className="h-4 w-4 text-primary" />
                    <span className="text-sm font-semibold text-foreground">Recent Conversations</span>
                    <span className="text-xs text-muted-foreground">(Last 10)</span>
                  </div>
                  <div className="relative pl-4 border-l-2 border-primary/20 space-y-3 max-h-48 overflow-y-auto">
                    <div className="p-3 rounded-xl bg-muted/50 text-center">
                      <MessageSquare className="h-5 w-5 text-muted-foreground mx-auto mb-1" />
                      <p className="text-xs text-muted-foreground">No conversations yet</p>
                    </div>
                  </div>
                </div>

                {/* Contact's Feeds - Card grid */}
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <Rss className="h-4 w-4 text-secondary" />
                    <span className="text-sm font-semibold text-foreground">Their Feeds</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    <div className="p-4 rounded-xl bg-muted/30 border border-border border-dashed text-center">
                      <Rss className="h-5 w-5 text-muted-foreground mx-auto mb-1" />
                      <p className="text-xs text-muted-foreground">No recent feeds from this contact</p>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-3">
                  <Button variant="outline" className="flex-1">
                    <Calendar className="h-4 w-4 mr-2" />
                    Schedule
                  </Button>
                  <Button className="flex-1 gradient-primary text-primary-foreground border-0">
                    <MessageSquare className="h-4 w-4 mr-2" />
                    Message
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}