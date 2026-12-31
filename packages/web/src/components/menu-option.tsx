import React from 'react';

/** A line of a menu that opens over the page, for a remote as for a mouse. */
export function MenuOption({
  icon,
  onPress,
  children,
}: {
  icon: React.ReactNode;
  onPress(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-ui="song-option"
      onClick={onPress}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start transition-colors hover:bg-white/10 focus-visible:bg-white/10 [&_svg]:size-5 [&_svg]:flex-none"
    >
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}
