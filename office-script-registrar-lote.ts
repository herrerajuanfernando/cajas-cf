/**
 * Office Script «Registrar lote app CF»
 * Lo llama Power Automate con el texto del lote que envía la app del celular.
 * - Valida el PIN.
 * - Descarta cajas cuyo ID ya está en la tabla (no duplica aunque el lote se envíe dos veces).
 * - Agrega las filas a tbl_SinPistolear y vuelve a poner las fórmulas de las columnas calculadas.
 * Formato del lote: "v1;<IdLote>;<n>|<caja>|<caja>…" ; campos de cada caja separados por ";".
 */
function main(workbook: ExcelScript.Workbook, lote: string, pin: string): string {
  const PIN_CORRECTO = "072631";
  if ((pin || "").trim() !== PIN_CORRECTO) return "RECHAZADO: PIN incorrecto";

  // Orden fijo de los campos (igual que CAMPOS_LOTE en app.js)
  const CAMPOS = ["ID", "Fuente código", "Fecha", "Finca", "Responsable", "Variedad", "Cliente", "Gramaje",
    "Punto Corte", "Característica", "Empaque", "Tallos", "Longitud", "Cantidad Cajas", "Núm. Bunch", "Marca",
    "Tipo Caja", "Num Palet", "OBSERVACIONES", "Pedido", "Caja n/N", "Subcliente", "Categoría",
    "Estado validación", "Corregidos", "Registrado en"];
  const NUMERICOS = new Set(["Tallos", "Longitud", "Cantidad Cajas", "Núm. Bunch"]);

  const tabla = workbook.getTable("tbl_SinPistolear");
  if (!tabla) return "ERROR: no existe la tabla tbl_SinPistolear";
  const encabezados = tabla.getHeaderRowRange().getValues()[0].map((h) => String(h).trim());
  const col = (n: string) => encabezados.indexOf(n);
  if (col("ID") < 0 || col("Lote") < 0 || col("Estado") < 0) return "ERROR: faltan las columnas nuevas (ID, Estado, Lote…)";

  const partes = (lote || "").split("|");
  const cab = partes[0].split(";");
  if (cab[0] !== "v1") return "ERROR: formato de lote desconocido: " + cab[0];
  const idLote = cab[1] || "";

  // IDs ya registrados
  const cuerpo = tabla.getRangeBetweenHeaderAndTotal();
  const nFilas = cuerpo.getRowCount();
  const existentes = new Set<string>();
  if (nFilas > 0) {
    const ids = tabla.getColumnByName("ID").getRangeBetweenHeaderAndTotal().getValues();
    for (const r of ids) { const v = String(r[0] ?? "").trim(); if (v) existentes.add(v); }
  }

  // columnas calculadas: se detectan en la última fila (fórmula en R1C1 para copiarla tal cual)
  let formulasR1C1: string[] = [];
  if (nFilas > 0) {
    const ultima = cuerpo.getRow(nFilas - 1);
    formulasR1C1 = ultima.getFormulasR1C1()[0].map((f) => String(f));
  }
  const esFormula = (j: number) => formulasR1C1.length > 0 && formulasR1C1[j].startsWith("=");

  const fechaASerial = (s: string): number | string => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return s;
    return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
  };

  const nuevas: (string | number | boolean)[][] = [];
  let duplicadas = 0;
  for (const caja of partes.slice(1)) {
    if (!caja.trim()) continue;
    const c = caja.split(";");
    const id = (c[0] || "").trim();
    if (id && existentes.has(id)) { duplicadas++; continue; }
    if (id) existentes.add(id);
    const fila: (string | number | boolean)[] = encabezados.map(() => "");
    CAMPOS.forEach((nombre, i) => {
      const j = col(nombre); if (j < 0) return;
      let v: string | number = (c[i] ?? "").trim();
      if (nombre === "Fecha") v = fechaASerial(v as string);
      else if (NUMERICOS.has(nombre) && v !== "" && !isNaN(Number(v))) v = Number(v);
      else if (nombre === "Gramaje" && /^\d+$/.test(v as string)) v = Number(v);
      fila[j] = v;
    });
    fila[col("Estado")] = "Pendiente";
    fila[col("Lote")] = idLote;
    nuevas.push(fila);
  }
  if (!nuevas.length) return `OK lote ${idLote}: 0 nuevas, ${duplicadas} duplicadas`;

  // escribir: valores en las columnas de datos; luego se reponen las fórmulas de las columnas calculadas
  tabla.addRows(-1, nuevas);
  const total = tabla.getRangeBetweenHeaderAndTotal().getRowCount();
  for (let k = total - nuevas.length; k < total; k++) {
    const fila = tabla.getRangeBetweenHeaderAndTotal().getRow(k);
    encabezados.forEach((_, j) => { if (esFormula(j)) fila.getCell(0, j).setFormulaR1C1(formulasR1C1[j]); });
    // el ID como texto (conserva ceros iniciales)
    fila.getCell(0, col("ID")).setNumberFormat("@");
  }
  return `OK lote ${idLote}: ${nuevas.length} nuevas, ${duplicadas} duplicadas`;
}
