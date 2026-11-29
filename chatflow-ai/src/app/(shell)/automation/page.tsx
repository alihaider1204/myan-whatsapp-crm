import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Automation from '@/views/Automation'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Automation />
    </Suspense>
  )
}
