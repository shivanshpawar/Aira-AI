import { useSessionRestore } from './features/auth/useSessionRestore.js'
import AppRouter from './app/router.jsx'
import { ErrorNotices } from './components/ErrorNotice.jsx'

const App = () => {
  useSessionRestore()

  return (
    <ErrorNotices>
      <AppRouter />
    </ErrorNotices>
  )
}

export default App
