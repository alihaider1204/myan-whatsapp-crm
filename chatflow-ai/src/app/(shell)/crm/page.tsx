import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import CRM from '@/views/CRM'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <CRM />
    </Suspense>
  )
}
