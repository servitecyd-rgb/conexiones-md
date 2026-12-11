# Conexiones MD — Taller especializado de reparación móvil

Sitio web desarrollado con Astro para Conexiones MD, Urachiche, Yaracuy, Venezuela.

## Identidad y enfoque
- Estética de taller electrónico: grafito profundo, naranja eléctrico y acentos cian.
- Portada con fotografía real del taller, horario y puntos clave (garantía, repuestos, iPhone/Android).
- Reparación de celulares (iPhone y Android), tablets y computadoras.
- Servicios con iconos propios; cada tarjeta abre WhatsApp con el servicio ya escrito.
- Galería de trabajos reales con visor de fotos ampliadas.
- Sección "Cómo trabajamos" (4 pasos), "Por qué elegirnos" y preguntas frecuentes.
- Formulario de consulta inicial que prepara un mensaje para WhatsApp.
- Opiniones de clientes (`src/data/opiniones.json`) y formulario para dejar una opinión (Netlify Forms).
- Menú móvil, botón flotante de WhatsApp y animaciones suaves (respetan "reducir movimiento").
- Contacto directo por WhatsApp: +58 412 0565259.

## Estructura
- `src/pages/index.astro` — contenido de la página (servicios, trabajos, preguntas, etc. están en listas al inicio del archivo).
- `src/styles/global.css` — estilos y colores (variables en `:root`).
- `src/components/Icon.astro` — iconos SVG.
- `src/assets/trabajos/` — fotos del taller. Astro las optimiza automáticamente (WebP en varios tamaños).
- `src/data/opiniones.json` — opiniones aprobadas: `{ "nombre", "estrellas", "texto", "fecha" }`.

## Ejecutar localmente
1. Instala Node.js 20 o superior.
2. En esta carpeta ejecuta `npm install`.
3. Ejecuta `npm run dev` y abre la dirección local que indique Astro.

## Antes de publicar
- Confirmar horario comercial y términos exactos de garantía.
- Añadir reseñas reales de clientes (no se han inventado testimonios).
- Revisar el contenido y las fotografías finales.
- Ejecutar `npm run build` para validar la compilación.

El formulario ofrece una orientación inicial; el diagnóstico y presupuesto definitivos se confirman al revisar físicamente el equipo.
