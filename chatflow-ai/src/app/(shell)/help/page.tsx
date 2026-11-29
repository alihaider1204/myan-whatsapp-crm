import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Help from '@/views/Help'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Help />
    </Suspense>
  )
}
