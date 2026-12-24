/** One loading look for every screen: a skeleton of the block strip and a line saying what is coming. */
export function Loading({ label, rows = 2 }: { label: string; rows?: number }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="sk-strip" aria-hidden="true">
        {Array.from({ length: rows * 14 }, (_, i) => <span key={i} style={{ animationDelay: `${(i % 14) * 60}ms` }} />)}
      </div>
      <span className="loading-label"><span className="loading-dot" aria-hidden="true" />{label}</span>
    </div>
  );
}

/** An empty container still says what will appear and why it is not there yet. */
export function Empty({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="empty" role="note">
      <span className="empty-icon" aria-hidden="true">{icon}</span>
      <div><b>{title}</b>{children && <p className="note" style={{ margin: "2px 0 0" }}>{children}</p>}</div>
    </div>
  );
}
