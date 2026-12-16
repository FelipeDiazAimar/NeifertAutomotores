-- Notificaciones del WhatsApp en el celular: cada dispositivo (suscripción push) elige si
-- quiere recibir los mensajes nuevos del WhatsApp. Las alertas del CRM no cambian.
alter table crm.push_subscriptions add column if not exists whatsapp boolean not null default false;
