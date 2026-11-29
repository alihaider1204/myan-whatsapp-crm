import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Inbox from '@/views/Inbox'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Inbox />
    </Suspense>
  )
}
