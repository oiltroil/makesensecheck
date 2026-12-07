import React from 'react';
import type { IssueRect } from '../dom/geometry';

interface UnderlineOverlayProps {
  rects: IssueRect[];
  activeIssueId: string | null;
}

export const UnderlineOverlay: React.FC<UnderlineOverlayProps> = React.memo(
  ({ rects, activeIssueId }) => {
    if (rects.length === 0) return null;

    return (
      <div aria-hidden="true" className="pointer-events-none fixed inset-0">
        {rects.map((r, idx) => {
          const isActive = r.issueId === activeIssueId;
          return (
            <div
              key={`${r.issueId}-${idx}`}
              className={`msc-underline msc-underline--${r.category}${
                isActive ? ' msc-underline--active' : ''
              }`}
              style={{
                left: `${r.left}px`,
                top: `${r.top}px`,
                width: `${r.width}px`,
                height: `${r.height}px`,
              }}
            />
          );
        })}
      </div>
    );
  }
);

UnderlineOverlay.displayName = 'UnderlineOverlay';
