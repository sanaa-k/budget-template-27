import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { supabaseAdmin } from '../../../lib/supabase'

export const dynamic = 'force-dynamic'

// Called by a small Google Apps Script that reads the Beacons "You made a sale" emails.
// Body: { email, sale_id?, event?: 'sale' | 'refund' }. The shared secret goes in the x-bt-secret header
// and must equal BEACONS_SYNC_SECRET.
function same(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''))
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y)
}

export async function POST(req) {
  if (!same(req.headers.get('x-bt-secret'), process.env.BEACONS_SYNC_SECRET)) {
    return NextResponse.json({ ok: false }, { status: 404 })
  }
  let b = {}
  try { b = await req.json() } catch {}
  const email = String(b.email || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ ok: true, skipped: 'no email' })
  const active = b.event !== 'refund'
  const { error } = await supabaseAdmin().from('purchasers').upsert(
    { email, active, source: 'beacons', sale_id: b.sale_id ? String(b.sale_id).slice(0, 80) : null, updated_at: new Date().toISOString() },
    { onConflict: 'email' }
  )
  if (error) return NextResponse.json({ ok: false }, { status: 500 })
  return NextResponse.json({ ok: true })
}
