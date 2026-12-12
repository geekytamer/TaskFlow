'use client';

import { useParams } from 'next/navigation';
import { AccessRoute } from '@/modules/authz/components/access-route';
import { PersonalPage } from '@/modules/authz/components/personal-page';

export default function PersonalRoute() {
  const { userId } = useParams<{ userId: string }>();
  return <AccessRoute permission="people.manage_roles"><PersonalPage userId={decodeURIComponent(userId)} /></AccessRoute>;
}
