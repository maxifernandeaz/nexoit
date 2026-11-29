export enum OrganizationType {
  MSP = 'MSP',
  CLIENT = 'CLIENT',
}

export enum OrganizationStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum Role {
  PLATFORM_ADMIN = 'PLATFORM_ADMIN',
  MSP_ADMIN = 'MSP_ADMIN',
  MSP_TECHNICIAN = 'MSP_TECHNICIAN',
  CLIENT_ADMIN = 'CLIENT_ADMIN',
  CLIENT_USER = 'CLIENT_USER',
}

export enum AssetCategory {
  WORKSTATION = 'WORKSTATION',
  LAPTOP = 'LAPTOP',
  SERVER = 'SERVER',
  NETWORK = 'NETWORK',
  PRINTER = 'PRINTER',
  PERIPHERAL = 'PERIPHERAL',
  MOBILE = 'MOBILE',
  OTHER = 'OTHER',
}

export enum AssetStatus {
  ACTIVE = 'ACTIVE',
  IN_STOCK = 'IN_STOCK',
  IN_MAINTENANCE = 'IN_MAINTENANCE',
  RETIRED = 'RETIRED',
}

export enum TicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_CLIENT = 'WAITING_CLIENT',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

export enum TicketPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum TicketCategory {
  HARDWARE = 'HARDWARE',
  SOFTWARE = 'SOFTWARE',
  NETWORK = 'NETWORK',
  ACCESS = 'ACCESS',
  OTHER = 'OTHER',
}
