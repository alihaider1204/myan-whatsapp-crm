export default function ContentSkeleton() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading">
      <div className="shimmer" style={{ width: 200, height: 22, borderRadius: 6, marginBottom: 10 }} />
      <div className="shimmer" style={{ width: 320, height: 13, borderRadius: 6, marginBottom: 28 }} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="shimmer" style={{ height: 92, borderRadius: 10 }} />
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 16, marginBottom: 16 }}>
        <div className="shimmer" style={{ height: 300, borderRadius: 10 }} />
        <div className="shimmer" style={{ height: 300, borderRadius: 10 }} />
      </div>

      <div className="shimmer" style={{ height: 180, borderRadius: 10 }} />
    </div>
  )
}
