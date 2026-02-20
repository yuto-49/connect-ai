import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type ChatState = {
  activeConversationId: string | null;
  activeAIThreadId: string | null;
  unreadNotifications: number;
  isMapOpen: boolean;
  setActiveConversationId: (id: string | null) => void;
  setActiveAIThreadId: (id: string | null) => void;
  setUnreadNotifications: (count: number) => void;
  incrementUnreadNotifications: () => void;
  clearUnreadNotifications: () => void;
  setMapOpen: (open: boolean) => void;
};

export const useChatStore = create<ChatState>()(
  persist(
    (set) => ({
      activeConversationId: null,
      activeAIThreadId: null,
      unreadNotifications: 0,
      isMapOpen: false,
      setActiveConversationId: (id) => set({ activeConversationId: id }),
      setActiveAIThreadId: (id) => set({ activeAIThreadId: id }),
      setUnreadNotifications: (count) => set({ unreadNotifications: Math.max(0, count) }),
      incrementUnreadNotifications: () =>
        set((state) => ({ unreadNotifications: state.unreadNotifications + 1 })),
      clearUnreadNotifications: () => set({ unreadNotifications: 0 }),
      setMapOpen: (open) => set({ isMapOpen: open }),
    }),
    {
      name: 'connectai-chat',
      partialize: (state) => ({
        activeConversationId: state.activeConversationId,
        activeAIThreadId: state.activeAIThreadId,
      }),
    },
  ),
);
