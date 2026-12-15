import service from "@/lib/request";
import type { AxiosRequestConfig } from "axios";

const UPLOAD_TIMEOUT_MS = 600000;

export interface KnowledgeDocumentItem {
  id: number;
  title: string;
  fileName: string;
  category?: string | null;
  pageCount?: number | null;
  chunkCount: number;
  status: number;
  sourceNote?: string | null;
  createTime?: string;
  updateTime?: string;
  libraryId: number;
  ownerId?: number | null;
  visibility: "PUBLIC" | "PRIVATE";
  reviewStatus: "NONE" | "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  reviewNote?: string;
  cleaningSummary?: string;
  indexStatus?: string;
  publicDocumentId?: number;
  version: number;
}

export interface KnowledgeUploadResult {
  documentId: number;
  pages: number;
  chunks: number;
  vectorIndexed: boolean;
  duplicate: boolean;
  cleaningSummary: string;
  libraryId: number;
}

export interface KnowledgeSearchHit {
  chunkKey: string;
  documentId: number;
  heading: string;
  score: number;
  content: string;
}

export interface KnowledgeUploadParams {
  file: File;
  title?: string;
  category?: string;
  password?: string;
  sourceNote?: string;
  libraryId?: number;
}

export interface KnowledgeLibrary {
  id: number;
  name: string;
  description: string;
  ownerId?: number | null;
}
export interface KnowledgeRoles {
  userId: number;
  admin: boolean;
  reviewer: boolean;
  roles: string[];
}
export interface KnowledgeContent {
  items: Array<{
    id: number;
    chunkSeq: number;
    heading: string;
    content: string;
    pageStart?: number;
    pageEnd?: number;
  }>;
  total: number;
  page: number;
  size: number;
}
export interface RoleMember {
  username: string;
  realName?: string;
  permissions: Omit<KnowledgeRoles, "userId">;
}
const ROOT = "/xunzhi/v1/interview/knowledge";

export const knowledgeService = {
  uploadDocument: async (params: KnowledgeUploadParams) => {
    const formData = new FormData();
    formData.append("file", params.file);
    if (params.title) formData.append("title", params.title);
    if (params.category) formData.append("category", params.category);
    if (params.password) formData.append("password", params.password);
    if (params.sourceNote) formData.append("sourceNote", params.sourceNote);
    if (params.libraryId)
      formData.append("libraryId", String(params.libraryId));
    return service.post<KnowledgeUploadResult, FormData>(
      "/xunzhi/v1/interview/knowledge/documents",
      formData,
      {
        timeout: UPLOAD_TIMEOUT_MS,
        headers: { "Content-Type": "multipart/form-data" },
      } satisfies AxiosRequestConfig,
    );
  },

  listDocuments: async (libraryId?: number) => {
    return service.get<KnowledgeDocumentItem[]>(
      "/xunzhi/v1/interview/knowledge/documents",
      { params: { libraryId } },
    );
  },

  deleteDocument: async (id: number) => {
    return service.post<null>(
      `/xunzhi/v1/interview/knowledge/documents/${id}/delete`,
    );
  },

  searchKnowledge: async (query: string, topK?: number, libraryId?: number) => {
    return service.get<KnowledgeSearchHit[]>(
      "/xunzhi/v1/interview/knowledge/search",
      { params: { query, topK, libraryId } },
    );
  },

  rebuildIndex: async (libraryId?: number) => {
    return service.post<number>(
      "/xunzhi/v1/interview/knowledge/rebuild-index",
      undefined,
      {
        timeout: UPLOAD_TIMEOUT_MS,
        params: { libraryId },
      } satisfies AxiosRequestConfig,
    );
  },
  libraries: () => service.get<KnowledgeLibrary[]>(`${ROOT}/libraries`),
  createLibrary: (name: string, description: string) =>
    service.post<KnowledgeLibrary>(`${ROOT}/libraries`, { name, description }),
  updateLibrary: (id: number, name: string, description: string) =>
    service.put<KnowledgeLibrary>(`${ROOT}/libraries/${id}`, {
      name,
      description,
    }),
  deleteLibrary: (id: number) =>
    service.post<null>(`${ROOT}/libraries/${id}/delete`),
  roles: () => service.get<KnowledgeRoles>("/xunzhi/v1/users/me/roles"),
  members: () => service.get<RoleMember[]>("/xunzhi/v1/users/role-members"),
  setReviewer: (username: string, enabled: boolean) =>
    service.post<null>(
      `/xunzhi/v1/users/${encodeURIComponent(username)}/reviewer`,
      { enabled },
    ),
  submit: (id: number) =>
    service.post<KnowledgeDocumentItem>(`${ROOT}/documents/${id}/submit`, {
      consent: true,
    }),
  cancel: (id: number) => service.post<null>(`${ROOT}/documents/${id}/cancel`),
  queue: () => service.get<KnowledgeDocumentItem[]>(`${ROOT}/review-queue`),
  review: (id: number, approve: boolean, note: string, version: number) =>
    service.post<KnowledgeDocumentItem>(`${ROOT}/documents/${id}/review`, {
      approve,
      note,
      version,
    }),
  content: (id: number, page = 1) =>
    service.get<KnowledgeContent>(`${ROOT}/documents/${id}/content`, {
      params: { page, size: 20 },
    }),
  updateMetadata: (
    id: number,
    metadata: { title: string; category: string; sourceNote: string },
  ) => service.put<KnowledgeDocumentItem>(`${ROOT}/documents/${id}`, metadata),
};
