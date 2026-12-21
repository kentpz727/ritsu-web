import type { HTMLAttributes } from 'react';

export type MaterialIconName =
  | 'add'
  | 'arrow_back'
  | 'assessment'
  | 'auto_graph'
  | 'bug_report'
  | 'close'
  | 'delete'
  | 'download'
  | 'edit'
  | 'emoji_events'
  | 'filter_list'
  | 'games'
  | 'help'
  | 'library_music'
  | 'music_note'
  | 'photo_library'
  | 'refresh'
  | 'save'
  | 'search'
  | 'settings'
  | 'share'
  | 'upload'
  | 'videogame_asset'
  | 'zoom_in';

interface MaterialIconProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  name: MaterialIconName;
  size?: number;
}

/**
 * Lightweight Google Material Symbols Rounded icon wrapper.
 * Uses the stylesheet in index.html so icons add minimal bytes to the entry chunk.
 */
export function MaterialIcon({ name, size, className, style, ...rest }: MaterialIconProps) {
  return (
    <span
      aria-hidden="true"
      className={className ? `material-symbols-rounded m-icon ${className}` : 'material-symbols-rounded m-icon'}
      style={size ? { fontSize: size, ...style } : style}
      {...rest}
    >
      {name}
    </span>
  );
}
