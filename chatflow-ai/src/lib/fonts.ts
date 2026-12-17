import { Bricolage_Grotesque, DM_Sans } from 'next/font/google'

export const displayFont = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
})

export const authBodyFont = DM_Sans({
  subsets: ['latin'],
  variable: '--font-auth',
  display: 'swap',
})
