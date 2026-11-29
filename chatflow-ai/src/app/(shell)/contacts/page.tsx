import { Suspense } from 'react'
import ContentSkeleton from '@/components/ContentSkeleton'
import Contacts from '@/views/Contacts'

export default function Page() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Contacts />
    </Suspense>
  )
}
