# Inspección de pozos sépticos · Q Berries

App de campo para inspeccionar pozos sépticos / succión de baños. Funciona sin internet, igual que las otras apps: se guarda en el celular y se envía a Google Sheets cuando hay señal.

## Inicio de sesión

Igual que las otras apps:

- Usuario: DNI de 8 números
- Primera vez: la contraseña es el DNI y la app pide crear una nueva
- Solo entran los DNI que estén en la hoja `ACCESO-POZOS`

El primer ingreso necesita internet y la URL de Apps Script. Después la sesión queda en el celular: puede abrir la app, inspeccionar y volver a entrar sin señal.

## Qué se carga y qué se escribe

Vienen del Excel **Succión de baños.xlsx**:

- Fundo (`Licapa I` = Fundo 1, `Licapa II` = Fundo 2)
- Codigo de baño, filtrado por el fundo
- Capacidad (m3)
- Tipo

El inspector escribe:

- Volumen acumulado estimado (m³)
- Observaciones

La **Fecha de inspección** se guarda sola. No aparece como campo.

Al escribir el volumen se calcula en vivo, con las mismas reglas y colores del Excel:

- Nivel de llenado (`VACIO`, `BAJO`, `MEDIO`, `POR LLENAR`, `CASI LLENO`, `LLENO`)
- Porcentaje de llenado (%)
- Prioridad de succión (`BAJA`, `MEDIA`, `ALTA`)
- Capacidad disponible (m3)

En vez de PDF, la app genera una **imagen PNG** para descargar, en el celular y sin internet.

El historial muestra las inspecciones de las **últimas 24 horas**. Debajo puede consultar lo guardado en Google Sheets con GET: fundo, código de baño o fechas. Las dos listas van paginadas.

## Cómo publicarla

1. Suba esta carpeta a un hosting HTTPS (Netlify, GitHub Pages).
2. En el celular abra la URL. En PC se bloquea, como las otras apps.
3. Chrome → **Instalar app**.

En local: Live Server en `http://127.0.0.1:5500`. No abra `index.html` con doble clic.

## Google Sheets + Apps Script

1. Cree un Spreadsheet vacío.
2. Extensiones → Apps Script. Pegue `gas/Code.gs`.
3. Ejecute `setupSheets` una vez.
4. En `ACCESO-POZOS` escriba el DNI y el nombre de cada inspector. Deje `PASSWORD_HASH` vacío.
5. Implementar → Nueva implementación → Aplicación web  
   Ejecutar como: **tú** · Acceso: **Cualquier persona**
6. Pegue la URL `/exec` en el primer ingreso o en **Ajustes** de la app.

Quedan dos hojas:

- `MATRIZ`: cada registro agrega una fila nueva, con las mismas columnas, encabezados y colores del Excel.
- `ACCESO-POZOS`: DNI, nombre y hash de contraseña.

El mismo `clientId` no vuelve a agregar la misma inspección.
