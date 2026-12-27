import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Home } from './pages/Home'
import { Broken } from './pages/Broken'
import { Orders } from './pages/Orders'
import { Tea } from './pages/Tea'

export function App() {
  return (
    <BrowserRouter>
      <nav><Link to="/">Home</Link> <Link to="/orders">My orders</Link> <Link to="/tea/7">Tea of the day</Link> <Link to="/offers">Offers</Link></nav>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/broken" element={<Broken />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/tea/:id" element={<Tea />} />
        <Route path="/cup/:id" element={<Tea />} />
        <Route path="/logout" element={<p>Bye</p>} />
      </Routes>
    </BrowserRouter>
  )
}
