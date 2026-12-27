import express from 'express'
import { db } from './db.js'
const app = express()
app.get('/api/tea/:id', async (req, res) => res.json(await db.query('SELECT * FROM teas WHERE id = $1', [req.params.id])))
// A GET that changes something: it should have been a POST.
app.get('/api/read-all', async (_req, res) => { await db.query('UPDATE messages SET seen = true'); res.json({ ok: true }) })
app.post('/api/leave', async (req, res) => { await db.query('DELETE FROM members WHERE id = $1', [req.body.id]); res.json({ ok: true }) })
app.listen(3000)
