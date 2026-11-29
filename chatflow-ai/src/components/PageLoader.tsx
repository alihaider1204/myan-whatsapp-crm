export default function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 18,
        background: 'var(--background, #F7F8FA)',
        zIndex: 250,
      }}
    >
      <div style={{ position: 'relative', width: 44, height: 44 }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid var(--border, #E4E7EC)' }} />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            border: '2px solid transparent',
            borderTopColor: 'var(--primary, #059669)',
            animation: 'chatflow-spin 0.8s linear infinite',
          }}
        />
      </div>
      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary, #64748B)' }}>
        {label}
      </div>
      <style>{`
        @keyframes chatflow-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}
