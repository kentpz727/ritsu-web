import type { ReactNode } from 'react';

interface OopsieStateProps {
  title?: string;
  message: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}

/**
 * Empty and error state featuring the "Oh noes!" mascot sticker from the
 * original Android app.
 */
export function OopsieState({ title, message, actions, compact = false }: OopsieStateProps) {
  return (
    <div className={compact ? 'oopsie-state compact' : 'oopsie-state'}>
      <img
        className="oopsie-img"
        src="/oopsie.png"
        alt=""
        width={compact ? 92 : 124}
        height={compact ? 92 : 124}
      />
      {title ? <h2 className="oopsie-title">{title}</h2> : null}
      <p className="oopsie-msg muted">{message}</p>
      {actions ? <div className="row oopsie-actions">{actions}</div> : null}
    </div>
  );
}
