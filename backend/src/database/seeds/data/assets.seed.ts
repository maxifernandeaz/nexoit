import { EntityManager } from 'typeorm';
import {
  Asset,
  type AssetSpecifications,
} from '../../entities/asset.entity.js';
import { AssetCategory, AssetStatus } from '../../entities/enums.js';
import type { SeedCounter } from '../seed-helpers.js';
import type {
  SeedOrganizationSlug,
  SeededOrganizations,
} from './organizations.seed.js';
import type { SeedUserEmail, SeededUsers } from './users-memberships.seed.js';

export type SeedAssetTag =
  | 'ACME-SRV-001'
  | 'ACME-NET-002'
  | 'ACME-LAP-003'
  | 'ACME-LAP-004'
  | 'ACME-WKS-005'
  | 'ACME-PRT-006'
  | 'ACME-PER-007'
  | 'ACME-MOB-008'
  | 'ACME-LAP-009'
  | 'ACME-OTH-010'
  | 'CSUR-SRV-001'
  | 'CSUR-WKS-002'
  | 'CSUR-NET-003'
  | 'CSUR-PRT-004'
  | 'CSUR-MOB-005'
  | 'TXNT-WKS-001'
  | 'TXNT-NET-002'
  | 'BETA-LAP-001';

export type SeededAssets = Record<SeedAssetTag, Asset>;

type AssetSeedInput = {
  assetTag: SeedAssetTag;
  organizationSlug: SeedOrganizationSlug;
  name: string;
  category: AssetCategory;
  status: AssetStatus;
  assignedUserEmail: SeedUserEmail | null;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  location: string | null;
  notes: string | null;
  specifications: AssetSpecifications | null;
};

const ASSET_DEFINITIONS: readonly AssetSeedInput[] = [
  // client-acme-ar (10 activos)
  {
    assetTag: 'ACME-SRV-001',
    organizationSlug: 'client-acme-ar',
    name: 'Servidor ERP Principal',
    category: AssetCategory.SERVER,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'Dell',
    model: 'PowerEdge R750',
    serialNumber: 'DL-R750-9901',
    location: 'Sala de Servidores - Rack A1',
    notes: 'Host de base de datos y facturación',
    specifications: { cpu: 'Xeon Silver 4314', ramGb: 128, storageTb: 4 },
  },
  {
    assetTag: 'ACME-NET-002',
    organizationSlug: 'client-acme-ar',
    name: 'Firewall Perimetral Sede Central',
    category: AssetCategory.NETWORK,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'Fortinet',
    model: 'FortiGate 100F',
    serialNumber: 'FG100F-88421',
    location: 'Sala de Servidores - Rack A1',
    notes: 'Enlace primario fibra + failover 4G',
    specifications: { ports: 22, vpnTunnels: 12, firmware: '7.4.3' },
  },
  {
    assetTag: 'ACME-LAP-003',
    organizationSlug: 'client-acme-ar',
    name: 'Notebook Gerencia Operaciones',
    category: AssetCategory.LAPTOP,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: 'client.admin@acme.local',
    brand: 'Lenovo',
    model: 'ThinkPad T14 Gen 4',
    serialNumber: 'LN-T14-44102',
    location: 'Piso 2 - Gerencia',
    notes: 'Equipo asignado a Carlos Méndez',
    specifications: { cpu: 'Core i7-1365U', ramGb: 32, ssdGb: 1024 },
  },
  {
    assetTag: 'ACME-LAP-004',
    organizationSlug: 'client-acme-ar',
    name: 'Notebook Analista Logística',
    category: AssetCategory.LAPTOP,
    status: AssetStatus.IN_MAINTENANCE,
    assignedUserEmail: 'client.user@acme.local',
    brand: 'HP',
    model: 'EliteBook 840 G10',
    serialNumber: 'HP-840-77320',
    location: 'Piso 1 - Logística',
    notes: 'En revisión por recalentamiento de batería',
    specifications: { cpu: 'Core i5-1345U', ramGb: 16, ssdGb: 512 },
  },
  {
    assetTag: 'ACME-WKS-005',
    organizationSlug: 'client-acme-ar',
    name: 'Workstation Despacho Depósito',
    category: AssetCategory.WORKSTATION,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: 'client.user@acme.local',
    brand: 'Dell',
    model: 'OptiPlex 7010',
    serialNumber: 'DL-7010-55190',
    location: 'Depósito Norte - Puesto 3',
    notes: 'Terminal fija de remitos y etiquetas',
    specifications: { cpu: 'Core i5-13500', ramGb: 16, ssdGb: 512 },
  },
  {
    assetTag: 'ACME-PRT-006',
    organizationSlug: 'client-acme-ar',
    name: 'Impresora Multifunción Administración',
    category: AssetCategory.PRINTER,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'Brother',
    model: 'MFC-L8900CDW',
    serialNumber: 'BR-8900-12049',
    location: 'Piso 1 - Administración',
    notes: 'Cola de impresión compartida por red',
    specifications: { color: true, duplex: true, ip: '10.20.1.45' },
  },
  {
    assetTag: 'ACME-PER-007',
    organizationSlug: 'client-acme-ar',
    name: 'Monitor Ultrawide 34" Reserva',
    category: AssetCategory.PERIPHERAL,
    status: AssetStatus.IN_STOCK,
    assignedUserEmail: null,
    brand: 'LG',
    model: '34WP65C-B',
    serialNumber: 'LG-34WP-31008',
    location: 'Pañol IT - Estante B2',
    notes: 'Disponible para nuevo ingreso',
    specifications: { inches: 34, resolution: '3440x1440', usbC: true },
  },
  {
    assetTag: 'ACME-MOB-008',
    organizationSlug: 'client-acme-ar',
    name: 'Colector Móvil Inventario #1',
    category: AssetCategory.MOBILE,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: 'client.user@acme.local',
    brand: 'Zebra',
    model: 'TC26',
    serialNumber: 'ZB-TC26-66201',
    location: 'Depósito Norte',
    notes: 'Lector de códigos 2D para picking',
    specifications: { os: 'Android 13', scanner: 'SE4710', lte: true },
  },
  {
    assetTag: 'ACME-LAP-009',
    organizationSlug: 'client-acme-ar',
    name: 'Notebook Backup Stock',
    category: AssetCategory.LAPTOP,
    status: AssetStatus.IN_STOCK,
    assignedUserEmail: null,
    brand: 'Lenovo',
    model: 'ThinkPad E14 Gen 5',
    serialNumber: 'LN-E14-90211',
    location: 'Pañol IT - Caja Fuerte',
    notes: 'Equipo de contingencia preconfigurado',
    specifications: { cpu: 'Ryzen 5 7530U', ramGb: 16, ssdGb: 512 },
  },
  {
    assetTag: 'ACME-OTH-010',
    organizationSlug: 'client-acme-ar',
    name: 'UPS Rack 3000VA Antiguo',
    category: AssetCategory.OTHER,
    status: AssetStatus.RETIRED,
    assignedUserEmail: null,
    brand: 'APC',
    model: 'Smart-UPS 3000',
    serialNumber: 'APC-3000-00412',
    location: 'Depósito Baja',
    notes: 'Baterías agotadas, dado de baja tras recambio',
    specifications: { va: 3000, rackUnits: 2 },
  },

  // client-clinica-sur (5 activos)
  {
    assetTag: 'CSUR-SRV-001',
    organizationSlug: 'client-clinica-sur',
    name: 'Servidor Historia Clínica Digital',
    category: AssetCategory.SERVER,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'HPE',
    model: 'ProLiant DL380 Gen10',
    serialNumber: 'HPE-DL380-4012',
    location: 'Datacenter Planta Baja',
    notes: 'Respaldo diario nocturno',
    specifications: { cpu: 'Xeon Gold 5218', ramGb: 256, raid: 'RAID 10' },
  },
  {
    assetTag: 'CSUR-WKS-002',
    organizationSlug: 'client-clinica-sur',
    name: 'Workstation Recepción Guardia',
    category: AssetCategory.WORKSTATION,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: 'multi.org@nexoit.local',
    brand: 'Dell',
    model: 'OptiPlex 5090',
    serialNumber: 'DL-5090-81920',
    location: 'Guardia Central - Mostrador 1',
    notes: 'Operación 24x7',
    specifications: { cpu: 'Core i5-11500', ramGb: 16, ssdGb: 256 },
  },
  {
    assetTag: 'CSUR-NET-003',
    organizationSlug: 'client-clinica-sur',
    name: 'Switch Core Piso 2',
    category: AssetCategory.NETWORK,
    status: AssetStatus.IN_MAINTENANCE,
    assignedUserEmail: null,
    brand: 'Cisco',
    model: 'Catalyst 9200L-48P',
    serialNumber: 'CS-9200-51903',
    location: 'Rack Piso 2 - Ala Sur',
    notes: 'Ventilador auxiliar con ruido intermitente',
    specifications: { ports: 48, poe: true, uplink: '10G SFP+' },
  },
  {
    assetTag: 'CSUR-PRT-004',
    organizationSlug: 'client-clinica-sur',
    name: 'Impresora Etiquetas Laboratorio',
    category: AssetCategory.PRINTER,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'Zebra',
    model: 'ZD421',
    serialNumber: 'ZB-ZD421-3310',
    location: 'Laboratorio - Toma de Muestras',
    notes: 'Impresión térmica directa',
    specifications: { dpi: 300, usb: true, ethernet: true },
  },
  {
    assetTag: 'CSUR-MOB-005',
    organizationSlug: 'client-clinica-sur',
    name: 'Tablet Enfermería Piso 3',
    category: AssetCategory.MOBILE,
    status: AssetStatus.IN_STOCK,
    assignedUserEmail: null,
    brand: 'Samsung',
    model: 'Galaxy Tab Active4 Pro',
    serialNumber: 'SM-T636-11902',
    location: 'Oficina Sistemas Clínica',
    notes: 'Pendiente de enrollamiento MDM',
    specifications: { os: 'Android 13', rugged: true },
  },

  // client-textil-norte (2 activos en org suspendida)
  {
    assetTag: 'TXNT-WKS-001',
    organizationSlug: 'client-textil-norte',
    name: 'PC Diseño Moldería',
    category: AssetCategory.WORKSTATION,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'HP',
    model: 'Z2 G9 Tower',
    serialNumber: 'HP-Z2G9-22190',
    location: 'Planta Textil - Diseño',
    notes: 'Uso de software CAD',
    specifications: { cpu: 'Core i7-13700', ramGb: 32, gpu: 'RTX A2000' },
  },
  {
    assetTag: 'TXNT-NET-002',
    organizationSlug: 'client-textil-norte',
    name: 'Router Sucursal Norte',
    category: AssetCategory.NETWORK,
    status: AssetStatus.RETIRED,
    assignedUserEmail: null,
    brand: 'MikroTik',
    model: 'RB4011iGS+',
    serialNumber: 'MT-4011-77801',
    location: 'Depósito Planta',
    notes: 'Reemplazado por equipo gestionado',
    specifications: { ports: 10, sfpPlus: 1 },
  },

  // client-beta-uno (1 activo en MSP Beta)
  {
    assetTag: 'BETA-LAP-001',
    organizationSlug: 'client-beta-uno',
    name: 'Notebook Socio Principal',
    category: AssetCategory.LAPTOP,
    status: AssetStatus.ACTIVE,
    assignedUserEmail: null,
    brand: 'Apple',
    model: 'MacBook Pro 14 M3',
    serialNumber: 'AP-MBP14-90441',
    location: 'Estudio Piso 5',
    notes: 'Encriptación FileVault activa',
    specifications: { chip: 'M3 Pro', ramGb: 18, ssdGb: 512 },
  },
];

export async function seedAssets(
  manager: EntityManager,
  organizations: SeededOrganizations,
  users: SeededUsers,
): Promise<{
  assets: SeededAssets;
  counter: SeedCounter;
}> {
  const assetRepo = manager.getRepository(Asset);
  const counter: SeedCounter = {
    entity: 'Asset',
    created: 0,
    skipped: 0,
  };

  const assets = {} as SeededAssets;

  for (const def of ASSET_DEFINITIONS) {
    const organizationId = organizations[def.organizationSlug].id;
    const normalizedTag = def.assetTag.trim().toUpperCase();

    const existing = await assetRepo.findOne({
      where: { organizationId, assetTag: normalizedTag },
      withDeleted: true,
    });

    if (existing) {
      assets[def.assetTag] = existing;
      counter.skipped += 1;
      continue;
    }

    const canAssignUser =
      def.status === AssetStatus.ACTIVE ||
      def.status === AssetStatus.IN_MAINTENANCE;

    const assignedUserId =
      canAssignUser && def.assignedUserEmail
        ? users[def.assignedUserEmail].id
        : null;

    const entity = assetRepo.create({
      organizationId,
      assignedUserId,
      name: def.name,
      assetTag: normalizedTag,
      category: def.category,
      status: def.status,
      brand: def.brand,
      model: def.model,
      serialNumber: def.serialNumber,
      location: def.location,
      notes: def.notes,
      specifications: def.specifications,
    });

    assets[def.assetTag] = await assetRepo.save(entity);
    counter.created += 1;
  }

  return { assets, counter };
}
