import type { Metadata } from 'next';
import { ChatSetting } from '@/components/chat-setting';
import { Card } from '@/components/ui/card';
import { getSettings } from '@/lib/arena/settings';

export const metadata: Metadata = { title: 'Settings', description: 'Settings for every match in this arena.' };
export const dynamic = 'force-dynamic';

export default function SettingsPage() {
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-primary">-- Settings --</h1>
        <p className="text-muted-foreground mt-2">[FOR EVERY MATCH IN THIS ARENA]</p>
      </header>
      <Card className="p-4"><ChatSetting initial={getSettings().chat} /></Card>
    </div>
  );
}
