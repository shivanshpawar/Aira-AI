import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import { act, createElement } from 'react'

const chat = { _id: 'a'.repeat(24), title: 'A test chat', provider: 'GEMINI', model: 'model-1' }
const otherChat = { ...chat, _id: 'b'.repeat(24), title: 'Second chat' }
const catalog = {
  uploadsEnabled: true,
  providers: [
    {
      id: 'GEMINI',
      label: 'Gemini',
      defaultModel: 'model-1',
      attachments: true,
      models: [
        { id: 'model-1', label: 'First' },
        { id: 'model-2', label: 'Second' },
      ],
    },
  ],
}

function installDom(t) {
  const dom = new JSDOM('<div id="root"></div>', {
    url: 'http://localhost:5173/chats/' + chat._id,
    pretendToBeVisual: true,
  })
  t.after(() => dom.window.close())
  const { window } = dom
  const desktop = Object.assign(new window.EventTarget(), { matches: false })
  const viewport = Object.assign(new window.EventTarget(), { height: 568, offsetTop: 0 })
  window.matchMedia = (query) =>
    query.includes('min-width') ? desktop : Object.assign(new window.EventTarget(), { matches: true })
  window.visualViewport = viewport
  window.HTMLElement.prototype.scrollIntoView = () => {}
  // jsdom doesn't implement the modal dialog methods.
  window.HTMLDialogElement.prototype.showModal = function () {
    this.opener = window.document.activeElement
    this.open = true
    this.querySelector('button').focus()
  }
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.opener?.focus()
  }
  Object.assign(globalThis, {
    window,
    document: window.document,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  })
  return { desktop, viewport }
}

const ok = (data) => Response.json({ success: true, data })
const failure = (status, message) => Response.json({ success: false, message }, { status })

test('mobile workspace handles navigation, a keyboard resize and rejected sends', async (t) => {
  const { desktop, viewport } = installDom(t)
  const vite = await createServer({
    configFile: false,
    envFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { createRoot } = await import('react-dom/client')
  const { Provider } = await import('react-redux')
  const { store } = await vite.ssrLoadModule('/src/store/store.js')
  const { default: App } = await vite.ssrLoadModule('/src/App.jsx')
  const { apiSlice } = await vite.ssrLoadModule('/src/services/api/apiSlice.js')
  const { setSignedOut } = await vite.ssrLoadModule('/src/features/auth/authSlice.js')
  const root = createRoot(document.getElementById('root'))
  t.after(async () => {
    await act(() => root.unmount())
    store.dispatch(apiSlice.util.resetApiState())
  })

  let sends = 0
  let failModel = true
  let failHistory = false
  let current = chat
  const messages = []
  const deletions = []
  const headers = Promise.withResolvers()
  const finish = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async (resource, init) => {
    const request = resource instanceof Request ? resource : new Request(resource, init)
    const path = new URL(request.url).pathname.replace('/api/v1', '')
    if (request.method === 'DELETE') {
      deletions.push(path)
      if (path === '/messages/2') return ok(messages.pop())
      if (path === '/chats/' + otherChat._id) return ok(otherChat)
      return failure(404, 'Unexpected deletion')
    }
    if (path === '/auth/refresh') return ok({ accessToken: 'test-access' })
    if (path === '/auth/login') {
      const { password } = await request.json()
      return password === 'fixture-password'
        ? ok({ accessToken: 'new-access' })
        : failure(401, 'Invalid email or password')
    }
    if (path === '/users/me') return ok({ name: 'Fixture' })
    if (path === '/chats/models') return ok(catalog)
    if (path === '/chats/archived') return ok({ items: [] })
    if (path === '/chats' && request.method === 'POST') return ok(otherChat)
    if (path === '/chats') {
      return ok({ items: [current, otherChat].filter((item) => !deletions.includes('/chats/' + item._id)) })
    }
    if (path === '/chats/' + otherChat._id) return ok(otherChat)
    if (path === '/messages/' + otherChat._id) return ok([])
    if (path === '/chats/' + chat._id) {
      if (request.method === 'PATCH') {
        if (failModel) return failure(503, 'Could not change models')
        current = { ...current, ...(await request.json()) }
      }
      return ok(current)
    }
    if (path === '/messages/' + chat._id) return failHistory ? failure(500, 'History offline') : ok(messages)
    if (path === '/messages/stream') {
      sends++
      if (sends === 1) return failure(409, 'Busy')
      const { content } = await request.json()
      await headers.promise
      const encoder = new TextEncoder()
      const body = new ReadableStream({
        async start(controller) {
          controller.enqueue(encoder.encode('data: {"type":"chunk","content":"Hello"}\n\n'))
          await finish.promise
          messages.push({ _id: '1', role: 'USER', content })
          messages.push({ _id: '2', role: 'ASSISTANT', content: 'Hello', status: 'COMPLETED' })
          controller.enqueue(encoder.encode('data: {"type":"done"}\n\n'))
          controller.close()
        },
      })
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    }
    return failure(404, 'Unexpected endpoint ' + path)
  })

  const find = (label) =>
    [...document.querySelectorAll('[aria-label="' + label + '"]')].find((item) => !item.closest('[inert]')) ||
    null
  const click = (element) => act(async () => element.click())
  const dialog = () => document.querySelector('dialog[open][role="alertdialog"]')
  const dialogAction = (label) =>
    click([...dialog().querySelectorAll('button')].find((button) => button.textContent === label))
  const openModels = async (expected) => {
    await click(find('Choose AI model'))
    const selected = document.querySelector('[role="option"][aria-selected="true"]')
    assert.equal(selected?.textContent, expected)
  }
  const selectSecondModel = async () => {
    await openModels('First')
    await click(
      [...find('AI model').querySelectorAll('[role="option"]')].find((item) => item.textContent === 'Second'),
    )
  }
  const change = async (field, value) => {
    await act(() => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set
      setter.call(field, value)
      field.dispatchEvent(
        new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
      )
    })
  }
  const until = async (ready) => {
    for (let i = 0; i < 80; i++) {
      if (ready()) return
      await act(() => new Promise((resolve) => setTimeout(resolve, 15)))
    }
    assert.fail('Unexpected workspace state: ' + document.body.textContent)
  }

  await act(async () => root.render(createElement(Provider, { store }, createElement(App))))
  await until(() => find('Message') && !find('Choose AI model').disabled)
  assert.match(document.body.textContent, /Start wherever your mind is/)
  const layout = document.querySelector('.workspace')
  assert.equal(layout.style.height, '568px')
  const resizeViewport = async () =>
    act(async () => {
      viewport.dispatchEvent(new window.Event('resize'))
      await new Promise((resolve) => window.requestAnimationFrame(resolve))
    })
  find('Message').focus()
  viewport.height = 290
  viewport.offsetTop = 35
  await resizeViewport()
  assert.equal(layout.dataset.keyboard, 'open')
  assert.equal(layout.style.height, '290px')
  assert.equal(layout.style.top, '35px')
  viewport.height = 568
  await resizeViewport()
  assert.equal(layout.dataset.keyboard, 'closed')
  assert.equal(layout.style.top, '0px')
  assert.equal(layout.style.height, '568px')
  viewport.offsetTop = 0
  find('Message').blur()

  const sidebar = document.querySelector('#sidebar')
  assert.ok(sidebar.hasAttribute('inert'))
  await click(find('Open navigation'))
  assert.ok(!sidebar.hasAttribute('inert'))
  assert.equal(document.activeElement, find('Close navigation'))
  await until(() => find('Actions for A test chat'))
  await click(find('Actions for A test chat'))
  await click(sidebar.querySelector('.menu-action--delete'))
  assert.match(dialog().textContent, /A test chat.*all its messages/)
  assert.equal(document.activeElement.textContent, 'Cancel')
  await act(() => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    dialog().dispatchEvent(new window.Event('cancel', { cancelable: true }))
  })
  assert.equal(dialog(), null)
  assert.equal(document.activeElement, find('Actions for A test chat'))
  assert.equal(layout.dataset.drawer, 'open')
  assert.deepEqual(deletions, [])
  await act(() =>
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    ),
  )
  assert.equal(document.activeElement, find('Open navigation'))
  assert.ok(sidebar.hasAttribute('inert'))
  Object.defineProperty(sidebar, 'offsetWidth', { value: 286 })
  const swipe = (type, x, y) =>
    act(() => {
      const touches = [{ clientX: x, clientY: y }]
      layout.dispatchEvent(
        Object.assign(new window.Event(type, { bubbles: true }), { touches, changedTouches: touches }),
      )
    })
  await swipe('touchstart', 2, 100)
  await swipe('touchmove', 145, 100)
  assert.equal(layout.style.getPropertyValue('--drawer-progress'), '0.5')
  await swipe('touchend', 150, 100)
  assert.equal(layout.dataset.drawer, 'open')
  assert.equal(layout.style.getPropertyValue('--drawer-progress'), '')
  await swipe('touchstart', 220, 100)
  await swipe('touchmove', 120, 100)
  await swipe('touchend', 70, 100)
  assert.equal(layout.dataset.drawer, 'closed')
  await swipe('touchstart', 2, 100)
  await swipe('touchmove', 5, 160)
  await swipe('touchend', 92, 200)
  assert.ok(sidebar.hasAttribute('inert'))

  await change(find('Message'), 'Keep this draft')
  await click(find('Open navigation'))
  await click(find(otherChat.title))
  await until(() => find('Message') && !find('Choose AI model').disabled)
  assert.equal(find('Message').value, '')
  assert.ok(sidebar.hasAttribute('inert'))
  await change(find('Message'), 'Second draft')
  await click(find('Open navigation'))
  await click(find(chat.title))
  await until(() => find('Message') && !find('Choose AI model').disabled)
  const field = find('Message')
  assert.equal(field.value, 'Keep this draft')
  await act(() => field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  assert.equal(sends, 0)
  await click(find('Send message'))
  await until(
    () => document.body.textContent.includes('Another message action') && !find('Send message')?.disabled,
  )
  assert.match(document.querySelector('.error-notices [role=alert]').textContent, /Another message action/)
  await click(find('Dismiss error'))
  assert.equal(document.querySelector('[role=alert]'), null)
  assert.equal(field.value, 'Keep this draft')
  await click(find('Send message'))
  await until(() => find('Stop response'))
  assert.equal(field.disabled, false)
  assert.equal(document.activeElement, field)
  assert.equal(field.value, '')
  await change(field, 'Next')
  await act(async () => headers.resolve())
  await until(() => document.body.textContent.includes('Hello'))
  assert.equal(field.value, 'Next')
  assert.equal(field.disabled, false)
  await change(field, 'Next question')
  await act(() =>
    field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })),
  )
  assert.equal(sends, 2)
  assert.ok(find('Stop response'))
  await act(async () => finish.resolve())
  await until(() => find('Send message') && !find('Send message').disabled)
  assert.equal(messages[0].content, 'Keep this draft')
  assert.equal(field.value, 'Next question')
  assert.deepEqual(store.getState().chatUi.drafts, {
    [chat._id]: { content: 'Next question' },
    [otherChat._id]: { content: 'Second draft' },
  })
  assert.deepEqual(store.getState().chatUi.submitting, {})
  assert.equal(sends, 2)
  await click(find('Edit and resend message'))
  assert.ok(find('Edit message'))
  assert.match(document.body.textContent, /Saving replaces every message after/)
  assert.ok(find('Choose AI model').disabled)
  await click(find('Cancel edit'))
  await click(find('Delete message'))
  assert.equal(dialog().querySelector('h2').textContent, 'Delete message?')
  await dialogAction('Cancel')
  assert.equal(dialog(), null)
  await click(find('Delete response'))
  assert.equal(dialog().querySelector('h2').textContent, 'Delete reply?')
  await click(find('Close dialog'))
  assert.equal(dialog(), null)
  await click(find('Delete response'))
  await click(dialog())
  assert.equal(dialog(), null)
  assert.deepEqual(deletions, [])
  await click(find('Delete response'))
  await dialogAction('Delete')
  await until(() => !find('Delete response') && !find('Choose AI model').disabled)
  assert.deepEqual(deletions, ['/messages/2'])
  assert.ok(find('Delete message'))
  await selectSecondModel()
  await until(
    () => document.body.textContent.includes('Could not change models') && !find('Choose AI model').disabled,
  )
  assert.equal(store.getState().chatUi.selection, null)
  failModel = false
  await selectSecondModel()
  await until(() => store.getState().chatUi.selection?.model === 'model-2')
  await openModels('Second')
  await click(find('Choose AI model'))

  desktop.matches = true
  await act(() => desktop.dispatchEvent(new window.Event('change')))
  assert.equal(layout.style.height, '')
  await click(find('Expand sidebar'))
  assert.equal(sidebar.dataset.expanded, 'true')
  const search = find('Search conversations')
  await change(search, 'test')
  await click(find('Collapse sidebar'))
  assert.equal(sidebar.dataset.expanded, 'false')
  assert.ok(search.closest('[inert]'))
  await click(find('Expand sidebar'))
  assert.equal(find('Search conversations'), search)
  assert.equal(search.value, 'test')
  await change(search, '')
  await until(() => find('Actions for A test chat'))
  await click(find('Actions for A test chat'))
  assert.match(sidebar.textContent, /Rename/)

  failHistory = true
  await act(() => {
    store.dispatch(apiSlice.util.invalidateTags(['Messages']))
  })
  await until(() => document.body.textContent.includes('History offline'))
  assert.ok(find('Choose AI model').disabled)
  failHistory = false
  await click(find('Dismiss error'))
  assert.equal(document.querySelector('[role=alert]'), null)
  const reload = [...document.querySelectorAll('main button')].find(
    (button) => button.textContent === 'Reload conversation',
  )
  await click(reload)
  await until(() => !find('Choose AI model').disabled)
  await change(find('Message'), 'Resume after settings')
  await click(find('Preferences'))
  await until(() => find('Conversation AI provider'))
  assert.equal(document.querySelector('main h1').textContent, 'Make AIRA yours')
  assert.equal(find('Conversation model').textContent, 'Second')
  await click(find(chat.title))
  await until(() => find('Message'))
  assert.equal(find('Message').value, 'Resume after settings')
  assert.equal(window.location.pathname, '/chats/' + chat._id)
  await act(() => {
    store.dispatch(setSignedOut())
  })
  assert.equal(store.getState().chatUi.selection, null)
  assert.equal(Object.keys(store.getState().api.queries).length, 0)
  assert.deepEqual(store.getState().chatUi.drafts, {})
  assert.equal(window.location.pathname, '/login')
  await change(document.querySelector('input[type=email]'), 'fixture@example.test')
  await change(document.querySelector('input[type=password]'), 'incorrect')
  for (let attempt = 0; attempt < 2; attempt++) {
    await click(document.querySelector('button[type=submit]'))
    await until(() => find('Dismiss error'))
    assert.match(
      document.querySelector('.error-notices [role=alert]').textContent,
      /Invalid email or password/,
    )
    await click(find('Dismiss error'))
    assert.equal(document.querySelector('[role=alert]'), null)
  }
  await change(document.querySelector('input[type=password]'), 'fixture-password')
  await click(document.querySelector('button[type=submit]'))
  await until(() => find('Message'))
  assert.equal(find('Message').value, '')
  assert.equal(window.location.pathname, '/chats/' + chat._id)

  await click(find('Expand sidebar'))
  await click(find('Archive'))
  await until(() => find('Search archive'))
  assert.equal(document.querySelector('main h1').textContent, 'Where old thoughts live')
  await click(find('Aira AI home'))
  await until(() => document.querySelector('main button') && !document.querySelector('main button').disabled)
  assert.equal(document.querySelector('main h1').textContent.trim(), "Hey, what's in your mind?")
  assert.equal(find('Choose AI model'), null)
  await click(document.querySelector('main button'))
  await until(() => find('Message'))
  assert.equal(window.location.pathname, '/chats/' + otherChat._id)
  await click(find('Actions for Second chat'))
  await click(find('Conversation actions').querySelector('.menu-action--delete'))
  assert.match(dialog().textContent, /Second chat/)
  await dialogAction('Delete')
  await until(() => window.location.pathname === '/chats' && !find('Second chat'))
  assert.deepEqual(deletions, ['/messages/2', '/chats/' + otherChat._id])
  assert.equal(dialog(), null)
})
