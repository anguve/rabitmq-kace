const common = {
  nmAsistencia: "202605150269910",
  feSolicitud: "2026-05-15 09:21:48",
  dniAsegurado: "C1140865365",
  dsNombreAsegurado: "ANDRES GUTIERREZ",
  dniSolicitante: "C1143148657",
  dsNombreSolicitante: "ANDRES GUTIERREZ",
  nmTelefono1: "3013603383",
  nmTelefono2: "3013603383",
  nmTelefono3: "3013603383",
  dsMunicipioOrigen: "BARRANQUILLA",
  dsDepartamentoOrigen: "ATLANTICO",
  dsDireccionOrigen:
    "CL. 110 #42-112 A 42-274, NTE. CENTRO HISTORICO, BARRANQUILLA, ATLÁNTICO, COLOMBIA",
  dsDetalleDireccionOrigen:
    "CONFIRMAR CON USUARIO UBICACIÓN REFERENCIA AV CIRCUNVALAR BAJANDO EL PUENTE DE ALAMEDA DEL RIO SENTIDO SUR NORTE \nPUNTO CERCANO: CL 112 # 42 - 19, BARRANQUILLA, ATLÁNTICO",
  dsCoordinadoAutomatico: "SI",
  dsServicio: "GRUA",
  dsLugarBusquedaRiesgo: "PRODUCCION",
  dsTipoAsistencia: "ASISTENCIA GLOBAL VIAJERA",
  dsRamo: "RAMO AUTOS",
  dsRiesgo: "IER532",
  dsMunicipioDestino: "BARRANQUILLA",
  dsDepartamentoDestino: "ATLANTICO",
  dsDireccionDestino: "CR 10 # 69 B - 42, LA CUCHILLA DE VILLATE, COMUNA 5",
  dsDetalleDireccionDestino:
    "CR 10 69B 42, TALLER QUE QUEDA EN BARRIO VILLATE \nPUNTO CERCANO: KR 10 # 69 B - 42, BARRANQUILLA, ATLÁNTICO",
  dsMarcaVehiculo: "KIA",
  dsLineaVehiculo: "- RIO SPICE  1.4 - TP 1400CC 4P 2AB2015",
  dsAplicacionCreador: "API PRESTACION",
  dsTipoDanoVehiculo: "AVERÍA",
  dsCategoriaExpediente: "Medio",
  cdEvento: "e3a73a09-1676-406a-9737-adced89f0ead",
  dniUsuarioCreacion: "C1000754761",
  cdEstadoExpediente: "0135",
  dsEstadoExpediente: "TRÁMITE",
};

const conProveedor = {
  feEstimadaLlegada: "2026/05/15 10:00:00",
  nmMinutosEstimadosLlegada: "38",
  dsNombreProveedor: "RECURSO PROPIO",
  dsNombreTecnico: "JOSE DAVID IBARRA VELILLA",
  nmTelefonoTecnico: "3183437656",
  cdRecurso: "1399999999",
};

/** Orden del flujo de prueba: Abierto → Aceptado → Desplazamiento → En Sitio → Finalizado */
const defaultPayloads = [
  {
    ...common,
    dsEstadoServicio: "Abierto",
    nmMinutosEstimadosLlegada: "0",
  },
  {
    ...common,
    dsEstadoServicio: "Aceptado",
    ...conProveedor,
  },
  {
    ...common,
    dsEstadoServicio: "Desplazamiento",
    ...conProveedor,
  },
  {
    ...common,
    dsEstadoServicio: "En Sitio",
    ...conProveedor,
  },
  {
    ...common,
    dsEstadoServicio: "Finalizado",
    ...conProveedor,
  },
];

const { MAX_PAYLOAD_SLOTS, DEFAULT_SEND_COUNT } = require("./payload-utils");

module.exports = {
  MAX_PAYLOAD_SLOTS,
  DEFAULT_SEND_COUNT,
  defaultPayloads,
  payloadLabels: defaultPayloads.map((p) => p.dsEstadoServicio),
};
