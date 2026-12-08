/*  config.js — lo único que Juan Fernando edita antes de publicar la app.  */
window.CONFIG_CF = {
  // 1) Enlace PRELLENADO del Forms (ver GUIA.md, paso 2).
  //    En Forms escriba PIN_AQUI en la pregunta «PIN» y LOTE_AQUI en la pregunta «Lote»,
  //    pida «Obtener vínculo rellenado previamente» y pegue el enlace aquí.
  FORMS_URL_PRELLENADO: "https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=BQcHLmrVpEOjV6YLCCVBE4sQ6Kzg8TZOhTIE6x8xay1UQU5SMkxXNUhUN09LTUNHWDcxUE1PNFJTVC4u&r57d17b84653e494285eccfa8a11d1803=PIN_AQUI&r20022b03be0e46dc9fc21609fb639ca2=LOTE_AQUI",

  // 2) Caracteres máximos del lote por envío (un lote = varias cajas en una sola respuesta del Forms).
  //    1.500 caracteres ≈ 10–12 cajas. No lo suba de 2.000: el enlace se vuelve demasiado largo.
  MAX_CARACTERES_LOTE: 1500,

  // 3) Regla de la «fecha de la foto del cuarto frío».
  //    null  = la fecha es el día en que se registra la caja.
  //    18    = lo registrado desde las 18:00 cuenta para la foto de la mañana siguiente.
  HORA_CAMBIO_DE_DIA: null,

  // 4) Confianza mínima por campo para no marcarlo en rojo (0–1).
  UMBRAL_CAMPO: 0.80,

  // 5) Días que se guarda en el celular el historial de cajas enviadas (para avisar duplicados).
  DIAS_HISTORIAL: 21,

  // 6) Personas que aparecen en «Su nombre», por finca. Edite esta lista cuando entre o salga alguien.
  //    Siempre aparece además la opción «Otro (escribir)».
  NOMBRES: {
    "Malchinguí": ["Jeyson Huatatoca", "Juan Fernando Herrera Eras"],
    "Pyganta": ["Juan Colcha", "Clemente Mamallacta", "Juan Fernando Herrera Eras"],
  },

  // 7) Direccion del script de Google (la misma de Flor Sobrante). Cada lote que se sube al Forms se guarda tambien en la hoja «Cajas».
  //    Vacia = no se guarda en Google Sheet.
  SHEET_URL: "https://script.google.com/macros/s/AKfycbyBRXE6cYQrqmtN9-vMl0YvY0cF9nlhPpOM5sgnNur6LUKSygtWRmlJ9NJ_5sP9hUvo/exec",

  VERSION: "1.7.4",
};
