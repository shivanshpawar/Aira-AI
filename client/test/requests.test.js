import assert from 'node:assert/strict'
import test from 'node:test'
import { store } from '../src/store/store.js'
import { setAccessToken, setSignedOut } from '../src/features/auth/authSlice.js'
import { apiSlice } from '../src/services/api/apiSlice.js'
import { authApi } from '../src/features/auth/authApi.js'
import { chatsApi } from '../src/features/chats/chatsApi.js'
import { settleDraft, submitDraft, updateDraft } from '../src/features/chats/chatUiSlice.js'
import { refreshAccessToken } from '../src/services/api/baseQueryWithReauth.js'
import { restoreSession } from '../src/features/auth/useSessionRestore.js'
import { streamChatMessage } from '../src/services/streaming/chatStream.js'

const eventStream = (body) => new Response(body, { headers: { 'content-type': 'text/event-stream' } })

test('a late send result cannot overwrite another draft or restore a signed-out chat', () => {
  const first = { chatId: 'chat', requestId: 'first' }
  const next = { chatId: 'chat', requestId: 'next' }
  const draft = () => store.getState().chatUi.drafts.chat
  store.dispatch(updateDraft({ chatId: 'chat', content: 'First' }))
  store.dispatch(submitDraft(first))
  store.dispatch(updateDraft({ chatId: 'chat', content: 'Next' }))
  store.dispatch(settleDraft({ ...first, accepted: false }))
  assert.equal(draft().content, 'Next')
  store.dispatch(submitDraft(next))
  store.dispatch(setSignedOut())
  store.dispatch(settleDraft({ ...next, accepted: false }))
  assert.equal(draft(), undefined)
  assert.deepEqual(store.getState().chatUi.submitting, {})
})

test('deleting a chat clears only its draft and only after the API confirms deletion', async (t) => {
  t.after(() => store.dispatch(setSignedOut()))
  store.dispatch(setAccessToken('test'))
  const drafts = () => store.getState().chatUi.drafts
  const file = { _id: 'file-id', originalName: 'notes.md' }
  store.dispatch(updateDraft({ chatId: 'first', content: 'Question' }))
  store.dispatch(updateDraft({ chatId: 'first', attachments: [file] }))
  store.dispatch(updateDraft({ chatId: 'other', content: 'Keep this' }))
  let busy = true
  t.mock.method(globalThis, 'fetch', async () =>
    busy
      ? Response.json({ success: false, message: 'Chat busy' }, { status: 409 })
      : Response.json({ success: true, data: { _id: 'first' } }),
  )
  const remove = () => store.dispatch(chatsApi.endpoints.deleteChat.initiate('first')).unwrap()
  await assert.rejects(remove, { status: 409 })
  assert.deepEqual(drafts().first, { content: 'Question', attachments: [file] })
  busy = false
  await remove()
  assert.deepEqual(drafts(), { other: { content: 'Keep this' } })
})

test('a JSON request and stream retry share a refresh, even with a late 401', async (t) => {
  t.after(() => store.dispatch(apiSlice.util.resetApiState()))
  store.dispatch(setAccessToken('old'))
  const session = store.getState().auth
  let rotations = 0
  let accepted = 0
  let reply = ''
  t.mock.method(globalThis, 'fetch', async (resource, init) => {
    const request = resource instanceof Request ? resource : new Request(resource, init)
    if (request.url.endsWith('/auth/refresh')) {
      rotations++
      await new Promise((resolve) => setTimeout(resolve, 30))
      return Response.json({ success: true, data: { accessToken: 'new' } })
    }
    if (request.headers.get('authorization') !== 'Bearer new') return Response.json({}, { status: 401 })
    if (request.url.endsWith('/users/me')) return Response.json({ success: true, data: { name: 'Fixture' } })
    const bytes = new TextEncoder().encode(
      'data: {"type":"chunk","content":"hello 🌍"}\r\n\r\ndata: {"type":"done"}',
    )
    return eventStream(
      new ReadableStream({
        start(controller) {
          for (const byte of bytes) controller.enqueue(new Uint8Array([byte]))
          controller.close()
        },
      }),
    )
  })

  const [user] = await Promise.all([
    store.dispatch(authApi.endpoints.getCurrentUser.initiate(undefined, { subscribe: false })).unwrap(),
    streamChatMessage({
      chatId: 'id',
      content: 'Hello',
      accessToken: session.accessToken,
      refreshAccessToken: () => store.dispatch(refreshAccessToken(session)),
      onAccepted: () => {
        accepted++
      },
      onChunk: (text) => {
        reply += text
      },
    }),
  ])
  assert.equal(user.name, 'Fixture')
  assert.equal(accepted, 1)
  assert.equal(reply, 'hello 🌍')
  assert.equal(await store.dispatch(refreshAccessToken(session)), 'new')
  assert.equal(rotations, 1)
})

test('signing out during a rotation cannot restore the old account', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ success: true, data: { accessToken: 'late' } }),
  )
  const pending = store.dispatch(refreshAccessToken())
  store.dispatch(setSignedOut())
  assert.equal(await pending, null)
  assert.equal(store.getState().auth.accessToken, null)
})

test('a page reload retries a racing cookie rotation but respects logout and connection failures', async (t) => {
  t.after(() => store.dispatch(setSignedOut()))
  const responses = [
    Response.json({ message: 'Invalid session' }, { status: 401 }),
    Response.json({ success: true, data: { accessToken: 'restored' } }),
    Response.json({ message: 'Service offline' }, { status: 503 }),
    Response.json({ message: 'Refresh token is missing' }, { status: 401 }),
  ]
  t.mock.method(globalThis, 'fetch', async (request) => {
    assert.equal(request.credentials, 'include')
    assert.equal(request.keepalive, true)
    assert.equal(request.cache, 'no-store')
    return responses.shift()
  })
  await restoreSession(store.dispatch)
  assert.equal(store.getState().auth.accessToken, 'restored')
  await restoreSession(store.dispatch)
  assert.equal(store.getState().auth.status, 'restoreFailed')
  await restoreSession(store.dispatch)
  assert.equal(store.getState().auth.status, 'signedOut')
  assert.equal(responses.length, 0)
})

test('rejects a truncated reply and reports provider errors', async (t) => {
  let body = 'data: {"type":"chunk","content":"part"}\n\n'
  t.mock.method(globalThis, 'fetch', async () => eventStream(body))
  const send = () => streamChatMessage({ chatId: 'id', content: 'Hello', accessToken: 'test', onChunk() {} })
  await assert.rejects(send, /ended before/)
  body += 'data: {"type":"error","message":"Try later"}\n\n'
  await assert.rejects(send, /Try later/)
})
