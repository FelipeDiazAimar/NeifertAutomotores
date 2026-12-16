import pg from 'pg'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

// Uso: node --env-file=.env scripts/run-migration-push-whatsapp.mjs <carpeta-de-respaldo>
// Antes de tocar nada guarda la tabla entera (filas y columnas) en la carpeta indicada.
const carpeta = process.argv[2]
if (!carpeta) throw new Error('Falta la carpeta donde guardar el respaldo.')

const sql = readFileSync(new URL('./migrations/2026-12-15-push-whatsapp.sql', import.meta.url), 'utf8')
const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()

const columnas = "select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'crm' and table_name = 'push_subscriptions' order by ordinal_position"
const antes = await client.query(columnas)
const filas = await client.query('select * from crm.push_subscriptions order by id')
mkdirSync(carpeta, { recursive: true })
const archivo = `${carpeta}/crm.push_subscriptions-antes-de-2026-12-15-push-whatsapp.json`
writeFileSync(archivo, JSON.stringify({ fecha: new Date().toISOString(), columnas: antes.rows, filas: filas.rows }, null, 2))
console.log(`Respaldo: ${filas.rows.length} filas en ${archivo}`)

await client.query(sql)
const despues = await client.query(columnas)
const cuantas = await client.query('select count(*)::int as n from crm.push_subscriptions')
await client.end()
console.log('Columnas ahora:', despues.rows.map((c) => c.column_name).join(', '))
console.log(`Filas: ${filas.rows.length} antes, ${cuantas.rows[0].n} después.`)
