# Medición de Óptica & Cristal

Medición voluntaria, desactivada por defecto. El objetivo prioritario es medir cuentas nuevas. La integración no crea campañas, modifica presupuestos ni activa ventas.

## Estado verificado el 24 de diciembre de 2026

El conjunto web de Optica&Cristal tiene el ID público `1619200943307569`. Reutilizarlo. Meta confirmó el asistente de instalación manual y la lista de autorizados para opticaycristal.cl y sus subdominios. Se verificaron desactivadas la captura ampliada de detalles, las coincidencias avanzadas automáticas y los eventos automáticos. Revisar periódicamente las restricciones y los diagnósticos del origen.

En el proyecto opticaycristal del equipo optica-y-cristal se verificaron META_PIXEL_ID, META_MODE y META_CAPI_ACCESS_TOKEN solo para producción, esta última como secreto sensible. No regenerar el token para comprobarlo. Se aplicó la migración de métricas internas en el esquema de clientes de producción y se configuró JOURNEY_ENABLED. La versión para producción se preparó sobre 48f0e2a con la migración 037-journey.sql.

## Configuración

1. En [Administrador de eventos](https://www.facebook.com/events_manager2), identificar el origen web de Óptica & Cristal y verificar su categoría, dominios y restricciones. Desactivar coincidencias avanzadas automáticas y detección automática de eventos. No duplicar los eventos con el configurador visual ni con otro administrador de etiquetas. Si Meta restringe el origen o un evento, mantener la integración desactivada hasta revisar su alcance.
2. Obtener el ID del origen web y generar el token en Configuración → API de conversiones → Configurar manualmente. Usar únicamente secretos del servidor del proyecto existente. Evitar tokens en el chat, Git, archivos públicos o variables NEXT_PUBLIC. [Guía de Meta](https://developers.facebook.com/documentation/ads-commerce/conversions-api/get-started).
3. Configurar las variables antes de compilar y volver a desplegar cuando cambien. El layout puede quedar prerenderizado. Usar el origen exacto del entorno en CLIENT_APP_URL. Solo se expone al navegador el ID público del píxel.
4. Para métricas internas, ejecutar previamente sql/clients/037-journey.sql en el esquema de clientes del entorno correspondiente, con el mismo search_path que las demás migraciones de clientes. Revisar tablas y permisos antes de activar JOURNEY_ENABLED. Las conversiones de Meta funcionan independientemente de esta migración.
5. Antes de publicar, conciliar el código del SSD con el despliegue vigente. Hay diferencias en el flujo de crédito directo. No sustituir el simulador publicado. Probar la navegación y el registro en un entorno de pruebas con correo y base de datos aislados.

| Variable | Prueba aislada | Producción de Vercel |
| --- | --- | --- |
| META_MODE | test | production |
| META_PIXEL_ID | ID del origen de prueba | ID del origen autorizado |
| META_CAPI_ACCESS_TOKEN | Secreto del origen de prueba | Secreto del mismo origen de producción |
| META_TEST_EVENT_CODE | Código TEST de Probar eventos | Omitir |
| JOURNEY_ENABLED | true tras migrar o false | true tras migrar o false |

El modo test requiere un entorno distinto de producción. El modo production exige VERCEL_ENV=production y ausencia del código de prueba. Para desactivar ambos canales, usar META_MODE=off y recompilar. El código de prueba de la API no aísla los eventos ni se aplica al píxel del navegador. Usar un origen de prueba separado para datos sintéticos. [Pruebas y entrega de eventos](https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api).

## Eventos y límites

- La decisión voluntaria se guarda en oc_medicion_v1 por 180 días. Sin aceptación se omiten los eventos. Rechazar o retirar el permiso en Privacidad elimina los identificadores de este navegador. La autorización de registro sigue separada.
- El píxel usa configuración manual en la portada y /optica. Admite PageView, ViewContent, Search sin texto, AddToCart, ViewCart, WhatsAppClick, FindLocation y Lead. Se bloquea en URL o referencias con parámetros no admitidos. Para anuncios usar por ejemplo `utm_source=meta&utm_medium=paid_social&utm_id={{campaign.id}}`. En el catálogo se mide la apertura del detalle, sin enviar modelo, precio ni datos de consulta.
- Los enlaces a registro de acceso y crédito marcan el clic en la pestaña durante 30 segundos, solo si existe consentimiento. Al llegar al registro se comunican ClickRegister, PageView y el primer cambio del formulario (StartRegistration) mediante la API. Los visitantes que llegan directamente no generan un clic ficticio. El script de Meta no se instala en los formularios de cuenta, páginas de crédito ni áreas privadas.
- CompleteRegistration se genera exclusivamente en el servidor después de que Better Auth confirme la creación real dentro del registro web. La respuesta a un duplicado sigue siendo neutra. No se envía un evento al renderizar la bienvenida.
- Lead se genera al persistir una solicitud y se deduplica entre el píxel y el servidor con el mismo identificador aleatorio de pedido. [Deduplicación de Meta](https://developers.facebook.com/documentation/ads-commerce/conversions-api/deduplicate-pixel-and-server-events). No se dispara Purchase, AddPaymentInfo ni InitiateCheckout. Reservarlos para el futuro pago online.
- La API de conversiones usa IP, navegador y, si están disponibles, _fbp y _fbc. Solo se envían URL canónicas fijas. Los envíos se realizan tras la respuesta, con un único reintento para fallos transitorios usando el mismo ID. El servidor registra el nombre del evento confirmado cuando Meta responde con events_received igual a 1. En caso de error solo registra el nombre y, si existe, el código numérico. No hay cola persistente.
- Solo internamente, ViewBenefits cuenta visitas diarias a la página pública de crédito. La tabla oc_client_journey almacena para altas consentidas el último utm_id numérico disponible, fecha de alta y primeras fechas observadas de EmailVerified, FirstLogin y BenefitsViewed (apertura del detalle de niveles). No se reconstruyen visitas previas ni se completan datos de otros navegadores sin permiso. No se envían a Meta niveles, cupos, pagos, RUT, correo, teléfono ni historial.

## Verificación

Con el consentimiento rechazado, comprobar ausencia de solicitudes al píxel y a la API de Meta. Aceptar, revisar el catálogo y navegar a Mi cuenta. Confirmar en Probar eventos una sola alta nueva y ninguna por repetición, errores o recargas. Una solicitud guardada debe aparecer como un único Lead deduplicado. Revisar los diagnósticos, el origen y los campos de cada evento. Retirar el permiso y repetir. No probar con clientes reales.

Consulta interna de altas consentidas agrupadas por campaña y día de registro, en el esquema de clientes.

```sql
SELECT (registered_at AT TIME ZONE 'America/Santiago')::date AS dia, campaign_id,
       count(*) AS altas, count(verified_at) AS verificadas,
       count(first_login_at) AS ingresaron, count(benefits_at) AS vieron_beneficios
FROM oc_client_journey
GROUP BY 1, 2 ORDER BY 1 DESC;
```
