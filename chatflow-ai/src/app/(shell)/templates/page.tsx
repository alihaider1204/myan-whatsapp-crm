import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Templates from '@/views/Templates'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Templates />
    </Suspense>
  )
}
