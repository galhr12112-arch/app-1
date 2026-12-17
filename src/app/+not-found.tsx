import { router } from 'expo-router';

import { Button, EmptyState, Screen } from '@/components/ui';

export default function NotFound() {
  return (
    <Screen scroll={false} contentStyle={{ justifyContent: 'center' }}>
      <EmptyState
        icon="compass"
        title="Nothing here"
        message="That screen doesn’t exist. Let’s get you back to the studio."
        action={<Button label="Back to studio" onPress={() => router.replace('/')} />}
      />
    </Screen>
  );
}
