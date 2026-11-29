import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Billing from '@/views/Billing'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Billing />
    </Suspense>
  )
}
