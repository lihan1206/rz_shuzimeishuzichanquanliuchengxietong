export type UserRole = "ADMIN" | "ARTIST" | "REVIEWER" | "DESIGNER";
export type AssetStatus = "PENDING" | "REVIEWING" | "APPROVED" | "REJECTED" | "PUBLISHED";

export interface Project {
  id: string;
  name: string;
  description: string;
}

export interface Membership {
  id: string;
  role: string;
  project: Project;
}

export interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  role: UserRole;
  memberships?: Membership[];
}

export interface AssetVersion {
  id: string;
  versionNumber: number;
  fileName: string;
  originalName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
  createdAt: string;
}

export interface AssetComment {
  id: string;
  content: string;
  createdAt: string;
  user: {
    id: string;
    name: string;
    role: UserRole;
  };
}

export interface AssetActionLog {
  id: string;
  action: string;
  detail: string;
  createdAt: string;
  user: {
    id: string;
    name: string;
    role: UserRole;
  };
}

export interface Asset {
  id: string;
  name: string;
  description: string;
  type: string;
  category: string;
  status: AssetStatus;
  statusLabel: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  previewUrl: string | null;
  project: {
    id: string;
    name: string;
  } | null;
  creator: {
    id: string;
    name: string;
    username: string;
    role: UserRole;
  } | null;
  latestVersion: AssetVersion | null;
  versions: AssetVersion[];
  comments: AssetComment[];
  actionLogs: AssetActionLog[];
}

export interface NotificationItem {
  id: string;
  content: string;
  status: "UNREAD" | "READ";
  createdAt: string;
}

export interface DashboardOverview {
  projectsCount: number;
  assetsCount: number;
  pendingCount: number;
  unreadCount: number;
}
