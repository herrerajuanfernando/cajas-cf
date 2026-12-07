"""
actualizar_catalogos.py — Regenera catalogos.json a partir de la hoja «datos» del Excel
«Registro Cajas Sin Pistolear CF.xlsx». Ejecútelo cuando aparezcan clientes, empaques o
ubicaciones nuevas y vuelva a publicar la app.

Uso:
    pip install openpyxl
    python actualizar_catalogos.py "Registro Cajas Sin Pistolear CF.xlsx"
"""
import json, re, sys
from openpyxl import load_workbook

# Por defecto NO se publican nombres de clientes ni marcas de clientes (la página es pública).
# Para incluirlos (solo si la página se aloja en un sitio privado): python actualizar_catalogos.py archivo.xlsx --con-clientes
CON_CLIENTES = "--con-clientes" in sys.argv
MARCAS_PROPIAS = {"Florsani", "Pyganflor", "Elite", "Elite Full", "KRAFT"}
COLUMNAS = ["Finca", "Variedad", "Cliente", "Gramaje", "Punto Corte", "Característica", "Empaque",
            "Tallos", "Longitud", "Marca", "Tipo Caja", "Num Palet"]

def racks(ubicaciones):
    """Posiciones de cada rack por finca: las de «Num Palet» más la base A01-C06."""
    base = {f"{l}{n:02d}" for l in "ABC" for n in range(1, 7)}
    r = {f: {"Rack1": set(base), "Rack2": set(base)} for f in ("Malchinguí", "Pyganta")}
    for v in ubicaciones:
        m = re.match(r"(?i)^rack\s*(\d+)\s*([a-z])\s*(\d+)\s*(pyg)?$", v.strip())
        if m:
            finca = "Pyganta" if m[4] else "Malchinguí"
            r[finca].setdefault("Rack" + m[1], set()).add(m[2].upper() + m[3].zfill(2))
    return {f: {k: sorted(v) for k, v in d.items()} for f, d in r.items()}

def main(ruta):
    ws = load_workbook(ruta, data_only=True, read_only=True)["datos"]
    filas = list(ws.iter_rows(values_only=True))
    # la fila de encabezados es la que contiene «Cliente» y «Empaque»
    i = next(k for k, f in enumerate(filas) if f and "Cliente" in f and "Empaque" in f)
    enc = list(filas[i])
    cat = {c: set() for c in COLUMNAS}
    for f in filas[i + 1:]:
        for c in COLUMNAS:
            j = enc.index(c)
            if j < len(f) and f[j] not in (None, ""):
                v = f[j]
                v = str(int(v)) if isinstance(v, float) and v.is_integer() else str(v).strip()
                cat[c].add(v)
    cat["Característica"].add("NINGUNO")
    if not CON_CLIENTES:
        cat.pop("Cliente")
        cat["Marca"] = {m for m in cat["Marca"] if m in MARCAS_PROPIAS}
    salida = {c: sorted(v) for c, v in cat.items()}
    salida["Racks"] = racks(salida["Num Palet"])
    with open("catalogos.json", "w", encoding="utf-8") as fh:
        json.dump(salida, fh, ensure_ascii=False, indent=1)
    print("catalogos.json actualizado:", {c: len(v) for c, v in salida.items()})

if __name__ == "__main__":
    args = [x for x in sys.argv[1:] if not x.startswith("--")]
    main(args[0] if args else "Registro Cajas Sin Pistolear CF.xlsx")
