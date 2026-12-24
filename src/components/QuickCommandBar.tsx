import { useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';

interface QuickCommandBarProps {
  onSubmit: (text: string) => void;
}

export function QuickCommandBar({ onSubmit }: QuickCommandBarProps) {
  const [text, setText] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) return;
    onSubmit(cleaned);
    setText('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Quick add bar"
      data-testid="quick-command-bar"
      className="flex items-center gap-2 bg-white dark:bg-[#13161E] border border-[#E5E5E3] dark:border-[#232734] rounded-xl px-3.5 py-2 focus-within:border-[#3F5E78] dark:focus-within:border-[#5B7E9B] focus-within:shadow-xs transition-all duration-150"
    >
      <Plus
        aria-hidden="true"
        className="w-4 h-4 text-[#71717A] dark:text-[#A1A1AA] shrink-0"
      />
      <label htmlFor="cadence-quick-command-input" className="sr-only">
        Add a task, event, or study session
      </label>
      <input
        id="cadence-quick-command-input"
        data-testid="quick-command-input"
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Add task, event, or session..."
        autoComplete="off"
        className="flex-1 min-w-0 h-10 sm:h-9 text-[16px] sm:text-sm text-[#18181B] dark:text-[#F4F4F5] placeholder:text-[#71717A] dark:placeholder:text-[#8B8B96] bg-transparent focus:outline-none"
      />
      <button
        type="submit"
        data-testid="quick-command-submit"
        disabled={!text.trim()}
        aria-label="Open decision dialog"
        className="group/btn h-10 sm:h-8 px-3.5 sm:px-3 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-[#3F5E78] rounded-lg hover:bg-[#27272A] dark:hover:bg-[#4B6E8C] disabled:opacity-35 disabled:cursor-not-allowed transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <span>Add</span>
        <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover/btn:translate-x-0.5" />
      </button>
    </form>
  );
}
