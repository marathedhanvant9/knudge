import { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Check, PartyPopper, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SwipeableCard } from '@/components/SwipeableCard';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { deckApi, DeckItem } from '@/api/deck';
import { ActionCard } from '@/types';

// Helper to map API data to UI mock format until we fully unify types
const mapDeckItemToCard = (item: DeckItem): ActionCard => ({
  id: item.id,
  contact: {
    id: 'temp-deck-id', // Placeholder ID
    name: item.ui_title.replace('Send Follow-up to ', '').replace('Message ', '') || 'Unknown',
    // Optional fields from Contact interface are omitted (undefined)
    // bridge_map is undefined
  },
  context: item.ui_subtitle,
  draft: item.content_payload.draft_text || '',
  platform: item.platform as any,
  createdAt: new Date(item.created_at || Date.now()).toLocaleDateString(),
  priority: 'medium'
});

export default function Deck() {
  const [cards, setCards] = useState<ActionCard[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDeck();
  }, []);

  const loadDeck = async () => {
    try {
      const items = await deckApi.getDeck();
      const mappedCards = items.map(mapDeckItemToCard);
      setCards(mappedCards);
    } catch (error) {
      console.error("Failed to load deck:", error);
      toast.error("Failed to load action cards.");
    } finally {
      setLoading(false);
    }
  };

  const handleSwipeRight = async (cardId: string, updatedDraft?: string) => {
  // Optimistic UI update
    const card = cards.find((c) => c.id === cardId);
    setCards((prev) => prev.filter((c) => c.id !== cardId));

    if (card) {
      toast.success(`Message sent to ${card.contact.name}! ✨`);
      setCompletedCount((prev) => prev + 1);

      try {
        // Send EXECUTE action with updated draft if edited
        await deckApi.swipe(cardId, 'EXECUTE', updatedDraft ? { draft_text: updatedDraft } : undefined);
      } catch (error) {
        console.error("Failed to execute card:", error);
        toast.error("Failed to process action. Please try again.");
      // Revert optimistic update? For now, we assume success or reload.
      }
    }
  };

  const handleSwipeLeft = async (cardId: string) => {
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    try {
      await deckApi.swipe(cardId, 'SNOOZE');
    } catch (error) {
      console.error("Failed to snooze card:", error);
    }
  };

  const isEmpty = cards.length === 0;
  const totalCards = cards.length + completedCount; // Approx total
  const currentIndex = totalCards - cards.length + 1;

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="h-screen bg-background flex flex-col overflow-hidden">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border">
        <div className="flex items-center justify-between px-4 h-16">
          <Link to="/" className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors">
            <ChevronDown className="h-5 w-5 rotate-90" />
            <span className="text-sm font-medium">Back</span>
          </Link>
          <div className="text-center">
            <span className="font-semibold text-foreground">The Deck</span>
            {!isEmpty && (
              <p className="text-xs text-muted-foreground">
                {currentIndex} of {totalCards}
              </p>
            )}
          </div>
          <div className="w-16" />
        </div>
        
        {/* Progress bar */}
        {!isEmpty && (
          <div className="h-1 bg-muted">
            <motion.div
              className="h-full gradient-primary"
              initial={{ width: 0 }}
              animate={{ width: `${(currentIndex / totalCards) * 100}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
        )}
      </header>

      {/* Card Stack */}
      <main className="flex-1 relative overflow-hidden" style={{ height: 'calc(100vh - 65px)' }}>
        {isEmpty ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center"
          >
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
              className="h-20 w-20 rounded-full gradient-success flex items-center justify-center mb-6"
            >
              {completedCount > 0 ? (
                <PartyPopper className="h-10 w-10 text-success-foreground" />
              ) : (
                <Check className="h-10 w-10 text-success-foreground" />
              )}
            </motion.div>
            <h2 className="text-2xl font-bold text-foreground mb-2">
              {completedCount > 0 ? 'All Done!' : 'No Pending Messages'}
            </h2>
            <p className="text-muted-foreground mb-8">
              {completedCount > 0
                ? `You've sent ${completedCount} message${completedCount > 1 ? 's' : ''} today. Great job staying connected!`
                : 'Check back later for AI-generated message suggestions.'}
            </p>
            <Link to="/">
              <Button className="gradient-primary text-primary-foreground border-0">
                Back to Dashboard
              </Button>
            </Link>
          </motion.div>
        ) : (
          <div className="absolute inset-0">
            {/* Cards stack container */}
            <div className="relative w-full h-full">
              <AnimatePresence mode="popLayout">
                {cards.slice(0, 4).reverse().map((card, index, arr) => (
                  <SwipeableCard
                    key={card.id}
                    card={card}
                    onSwipeRight={(draft) => handleSwipeRight(card.id, draft)}
                    onSwipeLeft={() => handleSwipeLeft(card.id)}
                    isTop={index === arr.length - 1}
                    stackIndex={arr.length - 1 - index}
                  />
                ))}
              </AnimatePresence>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
