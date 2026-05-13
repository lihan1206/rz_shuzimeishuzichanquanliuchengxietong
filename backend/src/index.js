import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pino from "pino";
import pinoHttp from "pino-http";
import { PrismaClient, AssetStatus } from "@prisma/client";
import { z } from "zod";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const uploadRootDir = path.resolve(rootDir, "uploads");
const jwtSecret = process.env.JWT_SECRET || "replace-with-strong-secret";
const port = Number(process.env.PORT || 8000);

const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  transport:
    process.env.NODE_ENV === "production"
      ? undefined
      : {
          target: "pino-pretty",
          options: {
            colorize: false,
            translateTime: "SYS:standard",
          },
        },
});

const prisma = new PrismaClient();
const app = express();

app.use(
  pinoHttp({
    logger,
    autoLogging: true,
    serializers: {
      req(request) {
        return {
          method: request.method,
          url: request.url,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use("/uploads", express.static(uploadRootDir));

const statusLabelMap = {
  PENDING: "待审核",
  REVIEWING: "审核中",
  APPROVED: "已通过",
  REJECTED: "已拒绝",
  PUBLISHED: "已发布",
};

const typeMap = {
  ".png": "图片",
  ".jpg": "图片",
  ".jpeg": "图片",
  ".webp": "图片",
  ".gif": "图片",
  ".glb": "模型",
  ".fbx": "模型",
  ".obj": "模型",
  ".mp4": "视频",
  ".mov": "视频",
  ".json": "元数据",
  ".tga": "贴图",
};

const loginSchema = z.object({
  username: z.string().min(1, "请输入用户名"),
  password: z.string().min(1, "请输入密码"),
});

const commentSchema = z.object({
  content: z.string().trim().min(1, "评论内容不能为空").max(300, "评论内容不能超过 300 字"),
});

const statusSchema = z.object({
  status: z.nativeEnum(AssetStatus, { message: "状态值无效" }),
  comment: z.string().trim().max(300, "备注不能超过 300 字").optional().or(z.literal("")),
});

const assetMetaSchema = z.object({
  name: z.string().trim().min(1, "资产名称不能为空").max(60, "资产名称不能超过 60 字"),
  description: z.string().trim().min(1, "资产描述不能为空").max(300, "资产描述不能超过 300 字"),
  category: z.string().trim().min(1, "资产分类不能为空").max(30, "资产分类不能超过 30 字"),
  projectId: z.string().trim().min(1, "请选择所属项目"),
  tags: z
    .union([z.string(), z.array(z.string())])
    .transform((value) => {
      const values = Array.isArray(value) ? value : value.split(",");
      return values.map((item) => item.trim()).filter(Boolean);
    }),
});

function getFileType(originalName) {
  const ext = path.extname(originalName).toLowerCase();
  return typeMap[ext] || "其他";
}

function buildToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      role: user.role,
    },
    jwtSecret,
    { expiresIn: "7d" },
  );
}

const asyncHandler =
  (handler) =>
  (request, response, next) =>
    Promise.resolve(handler(request, response, next)).catch(next);

function normalizeAsset(asset) {
  const latestVersion = asset.versions?.[0] ?? null;
  const tags = asset.assetTags?.map((item) => item.tag.name) ?? [];
  const previewUrl = latestVersion?.mimeType?.startsWith("image/") ? latestVersion.filePath : null;

  return {
    id: asset.id,
    name: asset.name,
    description: asset.description,
    type: asset.type,
    category: asset.category,
    status: asset.status,
    statusLabel: statusLabelMap[asset.status],
    currentVersion: asset.currentVersion,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    project: asset.project
      ? {
          id: asset.project.id,
          name: asset.project.name,
        }
      : null,
    creator: asset.creator
      ? {
          id: asset.creator.id,
          name: asset.creator.name,
          username: asset.creator.username,
          role: asset.creator.role,
        }
      : null,
    tags,
    previewUrl,
    latestVersion,
    versions: asset.versions ?? [],
    comments:
      asset.comments?.map((comment) => ({
        id: comment.id,
        content: comment.content,
        createdAt: comment.createdAt,
        user: {
          id: comment.user.id,
          name: comment.user.name,
          role: comment.user.role,
        },
      })) ?? [],
    actionLogs:
      asset.actionLogs?.map((log) => ({
        id: log.id,
        action: log.action,
        detail: log.detail,
        createdAt: log.createdAt,
        user: {
          id: log.user.id,
          name: log.user.name,
          role: log.user.role,
        },
      })) ?? [],
  };
}

async function getOrCreateTags(names) {
  const uniqueNames = [...new Set(names)];
  const tags = [];

  for (const name of uniqueNames) {
    const tag = await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    tags.push(tag);
  }

  return tags;
}

async function writeNotification(userId, content) {
  return prisma.notification.create({
    data: {
      userId,
      content,
    },
  });
}

function ensureRole(user, allowRoles) {
  if (!allowRoles.includes(user.role)) {
    const error = new Error("当前角色没有此操作权限");
    error.status = 403;
    throw error;
  }
}

async function ensureAssetPermission(assetId, user) {
  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: {
      creator: true,
      project: true,
      versions: { orderBy: { versionNumber: "desc" } },
      assetTags: { include: { tag: true } },
      comments: {
        include: { user: true },
        orderBy: { createdAt: "desc" },
      },
      actionLogs: {
        include: { user: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!asset) {
    const error = new Error("资产不存在");
    error.status = 404;
    throw error;
  }

  const isOwner = asset.creatorId === user.id;
  const canManage = ["ADMIN", "REVIEWER"].includes(user.role);

  return { asset, isOwner, canManage };
}

const storage = multer.diskStorage({
  async destination(request, file, callback) {
    const assetId = request.params.id || crypto.randomUUID();
    const version = request.params.id ? "next" : "v1";
    const dir = path.resolve(uploadRootDir, "assets", assetId, version);
    try {
      await fs.mkdir(dir, { recursive: true });
      callback(null, dir);
    } catch (error) {
      callback(error, dir);
    }
  },
  filename(_request, file, callback) {
    const ext = path.extname(file.originalname);
    const safeName = path.basename(file.originalname, ext).replace(/[^\w\u4e00-\u9fa5-]/g, "-");
    callback(null, `${Date.now()}-${safeName}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
});

async function authMiddleware(request, _response, next) {
  try {
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) {
      const error = new Error("未登录或登录已过期");
      error.status = 401;
      throw error;
    }

    const token = authorization.replace("Bearer ", "");
    const payload = jwt.verify(token, jwtSecret);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        memberships: {
          include: {
            project: true,
          },
        },
      },
    });

    if (!user) {
      const error = new Error("用户不存在");
      error.status = 401;
      throw error;
    }

    request.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

app.get("/api/health", (_request, response) => {
  response.json({ message: "服务运行正常" });
});

app.post("/api/auth/login", async (request, response, next) => {
  try {
    const body = loginSchema.parse(request.body);
    const user = await prisma.user.findUnique({
      where: { username: body.username },
      include: {
        memberships: {
          include: {
            project: true,
          },
        },
      },
    });

    if (!user) {
      const error = new Error("用户名或密码错误");
      error.status = 401;
      throw error;
    }

    const isPasswordValid = await bcrypt.compare(body.password, user.passwordHash);
    if (!isPasswordValid) {
      const error = new Error("用户名或密码错误");
      error.status = 401;
      throw error;
    }

    response.json({
      message: "登录成功",
      token: buildToken(user),
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        email: user.email,
        role: user.role,
        memberships: user.memberships.map((item) => ({
          id: item.id,
          role: item.role,
          project: item.project,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/auth/me", authMiddleware, asyncHandler(async (request, response) => {
  const user = request.user;
  response.json({
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      memberships: user.memberships.map((item) => ({
        id: item.id,
        role: item.role,
        project: item.project,
      })),
    },
  });
}));

app.get("/api/projects", authMiddleware, asyncHandler(async (_request, response) => {
  const projects = await prisma.project.findMany({
    orderBy: { createdAt: "asc" },
  });
  response.json({ items: projects });
}));

app.get("/api/users", authMiddleware, asyncHandler(async (_request, response) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      username: true,
      email: true,
      role: true,
    },
    orderBy: { createdAt: "asc" },
  });
  response.json({ items: users });
}));

app.get("/api/tags", authMiddleware, asyncHandler(async (_request, response) => {
  const tags = await prisma.tag.findMany({
    orderBy: { name: "asc" },
  });
  response.json({ items: tags });
}));

app.get("/api/dashboard", authMiddleware, asyncHandler(async (request, response) => {
  const user = request.user;
  const [projectsCount, assetsCount, pendingCount, unreadCount, latestAssets] = await Promise.all([
    prisma.project.count(),
    prisma.asset.count(),
    prisma.asset.count({
      where: { status: { in: [AssetStatus.PENDING, AssetStatus.REVIEWING] } },
    }),
    prisma.notification.count({
      where: { userId: user.id, status: "UNREAD" },
    }),
    prisma.asset.findMany({
      take: 5,
      orderBy: { updatedAt: "desc" },
      include: {
        project: true,
        creator: true,
        versions: {
          take: 1,
          orderBy: { versionNumber: "desc" },
        },
        assetTags: {
          include: { tag: true },
        },
      },
    }),
  ]);

  response.json({
    overview: {
      projectsCount,
      assetsCount,
      pendingCount,
      unreadCount,
    },
    latestAssets: latestAssets.map((asset) => normalizeAsset(asset)),
  });
}));

app.get("/api/assets", authMiddleware, asyncHandler(async (request, response) => {
  const keyword = String(request.query.keyword || "").trim();
  const projectId = String(request.query.projectId || "").trim();
  const status = String(request.query.status || "").trim();
  const type = String(request.query.type || "").trim();
  const category = String(request.query.category || "").trim();

  const where = {
    ...(projectId ? { projectId } : {}),
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
    ...(category ? { category } : {}),
    ...(keyword
      ? {
          OR: [
            { name: { contains: keyword, mode: "insensitive" } },
            { description: { contains: keyword, mode: "insensitive" } },
            {
              assetTags: {
                some: {
                  tag: {
                    name: { contains: keyword, mode: "insensitive" },
                  },
                },
              },
            },
          ],
        }
      : {}),
  };

  const assets = await prisma.asset.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    include: {
      project: true,
      creator: true,
      versions: {
        orderBy: { versionNumber: "desc" },
      },
      assetTags: {
        include: { tag: true },
      },
    },
  });

  response.json({
    items: assets.map((asset) => normalizeAsset(asset)),
  });
}));

app.get("/api/assets/:id", authMiddleware, async (request, response, next) => {
  try {
    const { asset } = await ensureAssetPermission(request.params.id, request.user);
    const related = await prisma.asset.findMany({
      where: {
        id: { not: asset.id },
        projectId: asset.projectId,
        assetTags: {
          some: {
            tagId: {
              in: asset.assetTags.map((item) => item.tagId),
            },
          },
        },
      },
      take: 4,
      include: {
        project: true,
        creator: true,
        versions: {
          take: 1,
          orderBy: { versionNumber: "desc" },
        },
        assetTags: {
          include: { tag: true },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    response.json({
      item: normalizeAsset(asset),
      recommendations: related.map((item) => normalizeAsset(item)),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/assets", authMiddleware, upload.single("file"), async (request, response, next) => {
  try {
    ensureRole(request.user, ["ADMIN", "ARTIST", "DESIGNER"]);
    if (!request.file) {
      const error = new Error("请上传资产文件");
      error.status = 400;
      throw error;
    }

    const body = assetMetaSchema.parse(request.body);
    const tags = await getOrCreateTags(body.tags);
    const assetId = crypto.randomUUID();
    const targetDir = path.resolve(uploadRootDir, "assets", assetId, "v1");
    await fs.mkdir(targetDir, { recursive: true });
    const newPath = path.resolve(targetDir, request.file.filename);
    await fs.rename(request.file.path, newPath);

    const filePath = `/uploads/assets/${assetId}/v1/${request.file.filename}`;

    const asset = await prisma.$transaction(async (tx) => {
      const createdAsset = await tx.asset.create({
        data: {
          id: assetId,
          name: body.name,
          description: body.description,
          category: body.category,
          projectId: body.projectId,
          creatorId: request.user.id,
          type: getFileType(request.file.originalname),
          status: AssetStatus.PENDING,
          currentVersion: 1,
        },
      });

      await tx.assetVersion.create({
        data: {
          assetId: createdAsset.id,
          versionNumber: 1,
          fileName: request.file.filename,
          originalName: request.file.originalname,
          filePath,
          fileSize: request.file.size,
          mimeType: request.file.mimetype,
        },
      });

      if (tags.length > 0) {
        await tx.assetTag.createMany({
          data: tags.map((tag) => ({
            assetId: createdAsset.id,
            tagId: tag.id,
          })),
        });
      }

      await tx.assetActionLog.create({
        data: {
          assetId: createdAsset.id,
          userId: request.user.id,
          action: "上传资产",
          detail: `创建资产“${body.name}”并提交版本 V1。`,
        },
      });

      const reviewers = await tx.user.findMany({
        where: {
          role: { in: ["ADMIN", "REVIEWER"] },
        },
      });

      if (reviewers.length > 0) {
        await tx.notification.createMany({
          data: reviewers.map((user) => ({
            userId: user.id,
            content: `有新的资产“${body.name}”待审核。`,
          })),
        });
      }

      return tx.asset.findUnique({
        where: { id: createdAsset.id },
        include: {
          project: true,
          creator: true,
          versions: {
            orderBy: { versionNumber: "desc" },
          },
          assetTags: {
            include: { tag: true },
          },
          comments: {
            include: { user: true },
            orderBy: { createdAt: "desc" },
          },
          actionLogs: {
            include: { user: true },
            orderBy: { createdAt: "desc" },
          },
        },
      });
    });

    response.status(201).json({
      message: "资产上传成功",
      item: normalizeAsset(asset),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/assets/:id/versions", authMiddleware, upload.single("file"), async (request, response, next) => {
  try {
    if (!request.file) {
      const error = new Error("请上传新版本文件");
      error.status = 400;
      throw error;
    }

    const { asset, isOwner, canManage } = await ensureAssetPermission(request.params.id, request.user);
    if (!isOwner && !canManage) {
      const error = new Error("只有资产创建人或管理员可以上传新版本");
      error.status = 403;
      throw error;
    }

    const nextVersion = asset.currentVersion + 1;
    const targetDir = path.resolve(uploadRootDir, "assets", asset.id, `v${nextVersion}`);
    await fs.mkdir(targetDir, { recursive: true });
    const newPath = path.resolve(targetDir, request.file.filename);
    await fs.rename(request.file.path, newPath);

    const filePath = `/uploads/assets/${asset.id}/v${nextVersion}/${request.file.filename}`;

    const updatedAsset = await prisma.$transaction(async (tx) => {
      await tx.assetVersion.create({
        data: {
          assetId: asset.id,
          versionNumber: nextVersion,
          fileName: request.file.filename,
          originalName: request.file.originalname,
          filePath,
          fileSize: request.file.size,
          mimeType: request.file.mimetype,
        },
      });

      await tx.asset.update({
        where: { id: asset.id },
        data: {
          currentVersion: nextVersion,
          status: AssetStatus.PENDING,
        },
      });

      await tx.assetActionLog.create({
        data: {
          assetId: asset.id,
          userId: request.user.id,
          action: "上传新版本",
          detail: `上传了版本 V${nextVersion}，等待重新审核。`,
        },
      });

      const reviewers = await tx.user.findMany({
        where: {
          role: { in: ["ADMIN", "REVIEWER"] },
        },
      });

      if (reviewers.length > 0) {
        await tx.notification.createMany({
          data: reviewers.map((user) => ({
            userId: user.id,
            content: `资产“${asset.name}”已提交版本 V${nextVersion}，请尽快审核。`,
          })),
        });
      }

      return tx.asset.findUnique({
        where: { id: asset.id },
        include: {
          project: true,
          creator: true,
          versions: {
            orderBy: { versionNumber: "desc" },
          },
          assetTags: {
            include: { tag: true },
          },
          comments: {
            include: { user: true },
            orderBy: { createdAt: "desc" },
          },
          actionLogs: {
            include: { user: true },
            orderBy: { createdAt: "desc" },
          },
        },
      });
    });

    response.json({
      message: "新版本上传成功",
      item: normalizeAsset(updatedAsset),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/assets/:id/status", authMiddleware, async (request, response, next) => {
  try {
    ensureRole(request.user, ["ADMIN", "REVIEWER"]);
    const body = statusSchema.parse(request.body);
    const { asset } = await ensureAssetPermission(request.params.id, request.user);

    const updatedAsset = await prisma.$transaction(async (tx) => {
      await tx.asset.update({
        where: { id: asset.id },
        data: {
          status: body.status,
        },
      });

      await tx.assetActionLog.create({
        data: {
          assetId: asset.id,
          userId: request.user.id,
          action: `状态更新为${statusLabelMap[body.status]}`,
          detail: body.comment?.trim() || `资产状态变更为${statusLabelMap[body.status]}。`,
        },
      });

      if (body.comment?.trim()) {
        await tx.assetComment.create({
          data: {
            assetId: asset.id,
            userId: request.user.id,
            content: body.comment.trim(),
          },
        });
      }

      await tx.notification.create({
        data: {
          userId: asset.creatorId,
          content: `资产“${asset.name}”状态已更新为${statusLabelMap[body.status]}。`,
        },
      });

      return tx.asset.findUnique({
        where: { id: asset.id },
        include: {
          project: true,
          creator: true,
          versions: {
            orderBy: { versionNumber: "desc" },
          },
          assetTags: {
            include: { tag: true },
          },
          comments: {
            include: { user: true },
            orderBy: { createdAt: "desc" },
          },
          actionLogs: {
            include: { user: true },
            orderBy: { createdAt: "desc" },
          },
        },
      });
    });

    response.json({
      message: "资产状态更新成功",
      item: normalizeAsset(updatedAsset),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/assets/:id/comments", authMiddleware, async (request, response, next) => {
  try {
    const body = commentSchema.parse(request.body);
    const { asset } = await ensureAssetPermission(request.params.id, request.user);
    await prisma.assetComment.create({
      data: {
        assetId: asset.id,
        userId: request.user.id,
        content: body.content,
      },
    });
    await prisma.assetActionLog.create({
      data: {
        assetId: asset.id,
        userId: request.user.id,
        action: "新增评论",
        detail: body.content,
      },
    });

    if (asset.creatorId !== request.user.id) {
      await writeNotification(asset.creatorId, `你的资产“${asset.name}”收到新的评论。`);
    }

    response.json({ message: "评论提交成功" });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/assets/:id", authMiddleware, async (request, response, next) => {
  try {
    const { asset, isOwner, canManage } = await ensureAssetPermission(request.params.id, request.user);
    if (!isOwner && !canManage) {
      const error = new Error("只有资产创建人或管理员可以删除资产");
      error.status = 403;
      throw error;
    }

    await prisma.asset.delete({
      where: { id: asset.id },
    });

    await fs.rm(path.resolve(uploadRootDir, "assets", asset.id), { recursive: true, force: true });
    response.json({ message: "资产删除成功" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/notifications", authMiddleware, asyncHandler(async (request, response) => {
  const items = await prisma.notification.findMany({
    where: { userId: request.user.id },
    orderBy: { createdAt: "desc" },
  });
  response.json({ items });
}));

app.patch("/api/notifications/:id/read", authMiddleware, asyncHandler(async (request, response) => {
  const result = await prisma.notification.updateMany({
    where: {
      id: request.params.id,
      userId: request.user.id,
    },
    data: { status: "READ" },
  });
  if (result.count === 0) {
    const error = new Error("通知不存在");
    error.status = 404;
    throw error;
  }
  response.json({ message: "通知已标记为已读" });
}));

app.use((error, _request, response, _next) => {
  logger.error(error);
  const status = error.status || 500;
  const message = error?.issues?.[0]?.message || error.message || "服务器内部错误";
  response.status(status).json({ message });
});

async function bootstrap() {
  await fs.mkdir(uploadRootDir, { recursive: true });
  app.listen(port, "0.0.0.0", () => {
    logger.info(`后端服务已启动，端口 ${port}`);
  });
}

bootstrap().catch((error) => {
  logger.error(error);
  process.exit(1);
});
