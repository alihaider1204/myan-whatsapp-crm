import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Recruitment from '@/views/Recruitment'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Recruitment />
    </Suspense>
  )
}
