import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { supabaseAdmin, supabaseAnonServer } from '../../../lib/supabase'

export const dynamic = 'force-dynamic'

// ACCESS_CODES="beacons=abc123,free=xyz789" (label=code, comma separated). A new email that arrives with one of
// these codes (from the link in the purchase delivery, ?c=CODE) is added to the purchasers list.
// Emails that were switched off (refunded, revoked) are never re-activated by a code.
function matchCode(code) {
  const raw = process.env.ACCESS_CODES || ''
  const given = Buffer.from(String(code || ''))
  if (!given.length) return null
  for (const pair of raw.split(',')) {
    const i = pair.indexOf('=')
    if (i < 1) continue
    const label = pair.slice(0, i).trim()
    const want = Buffer.from(pair.slice(i + 1).trim())
    if (want.length && want.length === given.length && timingSafeEqual(want, given)) return label
  }
  return null
}

// Sends a sign-in link only to emails on the purchasers list.
// The reply is the same either way, so the form can't be used to check who bought.
export async function POST(req) {
  let email = '', code = ''
  try { const b = await req.json(); email = String(b.email || '').trim().toLowerCase(); code = String(b.code || '').trim() } catch {}
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ ok: true })

  const { data: row, error } = await supabaseAdmin().from('purchasers').select('active').eq('email', email).maybeSingle()
  if (error) return NextResponse.json({ ok: false }, { status: 500 })
  let data = row
  let badCode = false
  if (code && !(row && row.active)) {
    const label = matchCode(code)
    if (!label) badCode = true
    else if (!row) {
      const up = await supabaseAdmin().from('purchasers').upsert(
        { email, active: true, source: 'code:' + label, updated_at: new Date().toISOString() }, { onConflict: 'email' })
      if (up.error) return NextResponse.json({ ok: false }, { status: 500 })
      data = { active: true }
    }
  }
  if (badCode) return NextResponse.json({ ok: true, badCode: true })

  if (data && data.active) {
    const site = process.env.NEXT_PUBLIC_SITE_URL || req.headers.get('origin') || new URL(req.url).origin
    const r = await supabaseAnonServer().auth.signInWithOtp({ email, options: { emailRedirectTo: site, shouldCreateUser: true } })
    if (r.error) return NextResponse.json({ ok: false, error: r.error.message }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}
