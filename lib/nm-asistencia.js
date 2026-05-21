/** Suma `offset` a los últimos 5 dígitos de nmAsistencia (misma longitud total). */
function incrementNmAsistencia(base, offset = 0) {
  const s = String(base).trim();
  if (!/^\d+$/.test(s)) {
    throw new Error("nmAsistencia debe ser numérico.");
  }
  if (s.length < 5) {
    throw new Error("nmAsistencia debe tener al menos 5 dígitos.");
  }

  const prefix = s.slice(0, -5);
  const last5 = parseInt(s.slice(-5), 10);
  const next = last5 + offset;

  if (next < 0 || next > 99999) {
    throw new Error(
      `Los últimos 5 dígitos salen de rango (0–99999): ${last5} + ${offset} = ${next}`
    );
  }

  return prefix + String(next).padStart(5, "0");
}

function applyNmAsistenciaToPayloads(templates, nmAsistencia) {
  return templates.map((t) => {
    const copy = typeof t === "string" ? JSON.parse(t) : structuredClone(t);
    copy.nmAsistencia = nmAsistencia;
    return copy;
  });
}

module.exports = { incrementNmAsistencia, applyNmAsistenciaToPayloads };
