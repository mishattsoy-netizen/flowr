// src/app/api/account/delete/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !serviceKey || !anonKey) {
    return NextResponse.json({ success: false, error: 'Supabase not configured' }, { status: 500 });
  }

  // Extract and verify the caller's own JWT — the account to delete is
  // whoever this token belongs to, never a client-supplied id.
  const authHeader = req.headers.get('authorization');
  const token = authHeader?.replace('Bearer ', '');
  if (!token) {
    return NextResponse.json({ success: false, error: 'No token' }, { status: 401 });
  }

  const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await anonClient.auth.getUser(token);
  if (authError || !user) {
    return NextResponse.json({ success: false, error: 'Invalid session' }, { status: 401 });
  }

  const uid = user.id;
  const serviceClient = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Explicit per-table deletes, children before parents — not every table's
  // ON DELETE CASCADE to auth.users is confirmed (conversations/messages
  // were created outside tracked migrations). Stop and report on the first
  // failure rather than continuing: a still-existing auth account with some
  // data already gone is a safer failure state than a deleted auth account
  // with orphaned rows nothing can ever query again.
  const { data: conversations, error: convFetchError } = await serviceClient
    .from('conversations')
    .select('id')
    .eq('user_id', uid);
  if (convFetchError) {
    return NextResponse.json({ success: false, error: `Failed to list conversations: ${convFetchError.message}` }, { status: 500 });
  }

  const conversationIds = (conversations ?? []).map(c => c.id);
  if (conversationIds.length > 0) {
    const { error: messagesError } = await serviceClient
      .from('messages')
      .delete()
      .in('conversation_id', conversationIds);
    if (messagesError) {
      return NextResponse.json({ success: false, error: `Failed to delete messages: ${messagesError.message}` }, { status: 500 });
    }
  }

  const deletions: Array<{ table: string; column: string }> = [
    { table: 'conversations', column: 'user_id' },
    { table: 'bento_layouts', column: 'user_id' },
    { table: 'settings', column: 'owner_id' },
    { table: 'tasks', column: 'owner_id' },
    { table: 'entities', column: 'owner_id' },
    { table: 'spaces', column: 'owner_id' },
    { table: 'user_subscriptions', column: 'user_id' },
  ];

  for (const { table, column } of deletions) {
    const { error } = await serviceClient.from(table).delete().eq(column, uid);
    if (error) {
      return NextResponse.json({ success: false, error: `Failed to delete ${table}: ${error.message}` }, { status: 500 });
    }
  }

  const { error: deleteUserError } = await serviceClient.auth.admin.deleteUser(uid);
  if (deleteUserError) {
    return NextResponse.json({ success: false, error: `Failed to delete auth account: ${deleteUserError.message}` }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
