/**
 * Campus alert composition and push, moved here from the Cloud Function
 * (functions.example.ts). Same privacy rule as the app's notify.ts: a preview
 * never carries a phone or ID number (PRD §7.3 rule 23).
 */

import type { Item } from '../../mobile/src/types';
import type { Env } from './env';
import { google } from './google';

const PHONE_RE = /(\+?\d[\d\s-]{7,}\d)/g;
const LONG_NUMBER_RE = /\b\d{6,}\b/g;

function stripSensitive(text: string): string {
  return text.replace(PHONE_RE, '•••').replace(LONG_NUMBER_RE, '•••').trim();
}

export interface AlertPreview {
  title: string;
  body: string;
}

export function buildAlertPreview(item: Item): AlertPreview {
  return {
    title: `Lost on campus: ${stripSensitive(item.title)}`,
    body: `${item.category} · last seen near ${item.lastSeenZone}. Tap if you have seen it.`,
  };
}

/** FCM topic push to campus_{campusId}. Best-effort: a failure is only logged. */
export async function pushCampusAlert(env: Env, item: Item, preview: AlertPreview): Promise<void> {
  try {
    const res = await google(
      env,
      `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            topic: `campus_${item.campusId}`,
            notification: preview,
            // Only identifiers travel in the payload, never contact or proof details.
            data: { itemId: item.id, campusId: item.campusId },
            android: { priority: 'HIGH' },
            apns: { payload: { aps: { sound: 'default' } } },
          },
        }),
      },
    );
    if (!res.ok) console.error('Campus push failed', res.status, await res.text());
  } catch (e) {
    console.error('Campus push failed', e);
  }
}
