import { useState, type ReactNode } from 'react'
import Sidebar from './Sidebar'
import Navbar from './Navbar'

export default function Layout({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [darkMode, setDarkMode] = useState(false)
  const sidebarWidth = collapsed ? 72 : 260

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--background)' }}>
      <Sidebar collapsed={collapsed} onCollapse={setCollapsed} />
      <div style={{ flex: 1, marginLeft: sidebarWidth, transition: 'margin-left 0.25s cubic-bezier(0.4,0,0.2,1)' }}>
        <Navbar sidebarWidth={sidebarWidth} darkMode={darkMode} onDarkMode={setDarkMode} />
        <main style={{ paddingTop: 64, minHeight: 'calc(100vh - 64px)' }}>
          <div className="page-enter">
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
