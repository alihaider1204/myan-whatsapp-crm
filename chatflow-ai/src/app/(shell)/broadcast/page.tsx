import { redirect } from 'next/navigation'

/** Broadcasts are handled by Campaigns */
export default function BroadcastPage() {
  redirect('/campaigns')
}
