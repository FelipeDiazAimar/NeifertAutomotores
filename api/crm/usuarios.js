import { createClient } from '@supabase/supabase-js'
import { emailDeUsuario } from '../../src/crm/lib/authEmail.js'
import { handleCheckAlertas } from './check-alertas.js'
import { handleWhatsappLectura, historialRespaldos } from '../../src/server/whatsappLectura.js'
import { avisoDelServidor, marcarDispositivo } from '../../src/server/avisosWhatsapp.js'

/** Serverless — alta de usuario, reset de contraseña, suscripción a push y
 *  email propio del CRM nuevo. `push_subscribe` y `guardar_mi_email` las puede
 *  usar cualquier usuario logueado (cada uno sobre sí mismo);
 *  `crear`/`reset_password` requieren rol admin o dueno. Todo en un mismo
 *  archivo porque el plan Hobby de Vercel tope a 12 funciones serverless —
 *  separarlas nos hizo pasarnos por 1.
 *
 *  POST /api/crm/usuarios
 *  Authorization: Bearer <access token del usuario logueado>
 *  body: { accion: 'crear',          usuario, nombre, rol, password, telefono? }
 *      | { accion: 'reset_password', id, password }
 *      | { accion: 'respaldos_whatsapp' } (admin/dueno: historial de respaldos del WhatsApp)
 *      | { accion: 'push_subscribe', endpoint, p256dh, auth }
 *      | { accion: 'push_whatsapp', endpoint, activo } (avisos del WhatsApp en este dispositivo)
 *      | { accion: 'wa_notificar', chatId, titulo, texto, excluirUsuario? } (lo llama el
 *        servidor de WhatsApp con la clave de servicio, no un usuario)
 *      | { accion: 'guardar_mi_email', email }
 *      | { accion: 'disparar_alertas' } (solo admin/dueno: corre la revisión
 *        de alertas como si la hubiera llamado el cron — para probar a mano
 *        desde el CRM sin exponer CRON_SECRET al navegador)
 */
export async function handleUsuarios(req, res, { env = process.env, deps = {} } = {}) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method !== 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })

  const url = env.VITE_SUPABASE_URL
  const anonKey = env.VITE_SUPABASE_ANON_KEY
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !anonKey || !serviceKey) {
    return res
      .status(501)
      .json({ ok: false, error: 'Faltan credenciales de Supabase en el servidor' })
  }

  const token = (req.headers.authorization || req.headers.Authorization || '').replace(
    /^Bearer\s+/i,
    ''
  )
  if (!token)
    return res.status(401).json({ ok: false, error: 'Falta el token de sesión' })

  const makeAnon =
    deps.makeAnon ||
    (() =>
      createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }))
  const makeAdmin =
    deps.makeAdmin ||
    (() =>
      createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }))

  const body = req.body || {}
  const aviso = await avisoDelServidor({ body, token, serviceKey, admin: makeAdmin(), deps })
  if (aviso) return res.status(aviso.status).json(aviso.json)

  const anon = makeAnon()
  const { data: authData, error: authErr } = await anon.auth.getUser(token)
  const uid = authData?.user?.id
  if (authErr || !uid)
    return res.status(401).json({ ok: false, error: 'Sesión inválida' })

  const admin = makeAdmin()

  const marca = await marcarDispositivo({ body, uid, admin })
  if (marca) return res.status(marca.status).json(marca.json)

  // push_subscribe: cualquier usuario logueado se suscribe a sí mismo, no
  // requiere ser admin/dueno.
  if (body.accion === 'push_subscribe') {
    const { endpoint, p256dh, auth: authKey } = body
    if (!endpoint || !p256dh || !authKey)
      return res.status(400).json({ ok: false, error: 'Faltan datos de la suscripción.' })
    const { error } = await admin
      .schema('crm')
      .from('push_subscriptions')
      .upsert(
        { usuario_id: uid, endpoint, p256dh, auth: authKey },
        { onConflict: 'endpoint' }
      )
    if (error) return res.status(500).json({ ok: false, error: error.message })
    return res.status(200).json({ ok: true })
  }

  // push_unsubscribe: borra la suscripción push del propio usuario (desactivar
  // avisos en ese navegador). Solo las suyas: filtra por usuario_id.
  if (body.accion === 'push_unsubscribe') {
    const { endpoint } = body
    if (!endpoint) return res.status(400).json({ ok: false, error: 'Falta el endpoint.' })
    const { error } = await admin
      .schema('crm')
      .from('push_subscriptions')
      .delete()
      .eq('usuario_id', uid)
      .eq('endpoint', endpoint)
    if (error) return res.status(500).json({ ok: false, error: error.message })
    return res.status(200).json({ ok: true })
  }

  // guardar_mi_email: cualquier usuario logueado guarda SU propio email
  // (para las alertas) — no requiere ser admin/dueno. Va con service_role
  // porque las policies de crm.usuarios solo dejan update a admin/dueno.
  if (body.accion === 'guardar_mi_email') {
    const email = String(body.email ?? '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Email inválido.' })
    }
    const { error } = await admin
      .schema('crm')
      .from('usuarios')
      .update({ email })
      .eq('id', uid)
    if (error) return res.status(500).json({ ok: false, error: error.message })
    return res.status(200).json({ ok: true })
  }

  const { data: caller, error: callerErr } = await admin
    .schema('crm')
    .from('usuarios')
    .select('rol, activo')
    .eq('id', uid)
    .maybeSingle()
  if (callerErr) return res.status(500).json({ ok: false, error: callerErr.message })
  if (!caller || !caller.activo || !['admin', 'dueno'].includes(caller.rol)) {
    return res
      .status(403)
      .json({ ok: false, error: 'No tenés permiso para gestionar usuarios' })
  }

  try {
    if (body.accion === 'disparar_alertas') {
      const ejecutar =
        deps.ejecutarChequeo || ((rq, rs) => handleCheckAlertas(rq, rs, { env }))
      const fakeReq = {
        method: 'POST',
        headers: { authorization: `Bearer ${env.CRON_SECRET}` },
        body: {},
      }
      let status = 200
      let payload = null
      const fakeRes = {
        setHeader() {},
        status(c) {
          status = c
          return this
        },
        json(b) {
          payload = b
          return this
        },
      }
      await ejecutar(fakeReq, fakeRes)
      return res.status(status).json(payload)
    }

    // Historial de respaldos de WhatsApp (solo admin/dueño, que son los que llegan hasta acá).
    if (body.accion === 'respaldos_whatsapp') {
      const leer = deps.historialRespaldos || historialRespaldos
      try {
        return res.status(200).json({ ok: true, ...(await leer(env, req)) })
      } catch (e) {
        // Sin línea asignada o sin base de WhatsApp: el mensaje ya dice qué falta.
        return res.status(e.status || 500).json({ ok: false, error: e.message })
      }
    }

    if (body.accion === 'crear') {
      const { usuario, nombre, rol, password } = body
      const telefono = String(body.telefono ?? '').trim().slice(0, 30) || null
      if (!usuario || !nombre || !rol || !password) {
        return res
          .status(400)
          .json({ ok: false, error: 'Faltan datos (usuario, nombre, rol, password)' })
      }
      const email = emailDeUsuario(usuario)
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nombre, rol },
      })
      if (createErr) {
        if (/already been registered|already registered/i.test(createErr.message)) {
          return res.status(409).json({ ok: false, error: 'Ese usuario ya existe' })
        }
        return res.status(400).json({ ok: false, error: createErr.message })
      }
      const authUser = created.user

      const { data: legacyU } = await admin
        .schema('crm_legacy')
        .from('usuarios')
        .select('id')
        .eq('usuario', usuario)
        .maybeSingle()

      const { error: upErr } = await admin
        .schema('crm')
        .from('usuarios')
        .upsert(
          {
            id: authUser.id,
            usuario,
            nombre,
            rol,
            activo: true,
            id_legacy: legacyU?.id ?? null,
            telefono,
          },
          { onConflict: 'id' }
        )
        .select()
      if (upErr) return res.status(400).json({ ok: false, error: upErr.message })

      return res.status(200).json({ ok: true, id: authUser.id })
    }

    if (body.accion === 'reset_password') {
      const { id, password } = body
      if (!id || !password)
        return res.status(400).json({ ok: false, error: 'Faltan id / password' })
      const { error } = await admin.auth.admin.updateUserById(id, { password })
      if (error) return res.status(400).json({ ok: false, error: error.message })
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ ok: false, error: 'Acción desconocida' })
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message })
  }
}

export default function handler(req, res) {
  // WhatsApp en solo lectura (PC servidor apagada): vercel.json manda /wa-lectura/api/*
  // acá con ?wa=<ruta>. Va en esta función por el tope de 12 funciones del plan Hobby.
  if (req.query?.wa !== undefined) return handleWhatsappLectura(req, res)
  return handleUsuarios(req, res)
}
