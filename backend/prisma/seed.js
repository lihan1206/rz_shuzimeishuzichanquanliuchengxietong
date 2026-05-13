import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { PrismaClient, AssetStatus, GlobalRole, NotificationStatus } from "@prisma/client";

const prisma = new PrismaClient();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadDir = path.resolve(__dirname, "../uploads/seeds");

const tinyPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9v1U1WQAAAABJRU5ErkJggg==";

async function ensureSeedFile(fileName) {
  await fs.mkdir(uploadDir, { recursive: true });
  const filePath = path.join(uploadDir, fileName);
  await fs.writeFile(filePath, Buffer.from(tinyPngBase64, "base64"));
  return `/uploads/seeds/${fileName}`;
}

async function upsertUser({ username, password, name, email, role }) {
  const passwordHash = await bcrypt.hash(password, 10);
  return prisma.user.upsert({
    where: { username },
    update: { name, email, role, passwordHash },
    create: { username, name, email, role, passwordHash },
  });
}

async function main() {
  const [admin, artist, reviewer, designer] = await Promise.all([
    upsertUser({
      username: "admin",
      password: "123456",
      name: "系统管理员",
      email: "admin@example.com",
      role: GlobalRole.ADMIN,
    }),
    upsertUser({
      username: "artist",
      password: "123456",
      name: "美术小林",
      email: "artist@example.com",
      role: GlobalRole.ARTIST,
    }),
    upsertUser({
      username: "reviewer",
      password: "123456",
      name: "审核小周",
      email: "reviewer@example.com",
      role: GlobalRole.REVIEWER,
    }),
    upsertUser({
      username: "designer",
      password: "123456",
      name: "设计小陈",
      email: "designer@example.com",
      role: GlobalRole.DESIGNER,
    }),
  ]);

  const project = await prisma.project.upsert({
    where: { name: "山海奇旅" },
    update: {
      description: "用于演示角色、场景与 UI 资源协同管理流程。",
    },
    create: {
      name: "山海奇旅",
      description: "用于演示角色、场景与 UI 资源协同管理流程。",
    },
  });

  await Promise.all([
    prisma.userProject.upsert({
      where: { userId_projectId: { userId: admin.id, projectId: project.id } },
      update: { role: "管理员" },
      create: { userId: admin.id, projectId: project.id, role: "管理员" },
    }),
    prisma.userProject.upsert({
      where: { userId_projectId: { userId: artist.id, projectId: project.id } },
      update: { role: "美术" },
      create: { userId: artist.id, projectId: project.id, role: "美术" },
    }),
    prisma.userProject.upsert({
      where: { userId_projectId: { userId: reviewer.id, projectId: project.id } },
      update: { role: "审核员" },
      create: { userId: reviewer.id, projectId: project.id, role: "审核员" },
    }),
    prisma.userProject.upsert({
      where: { userId_projectId: { userId: designer.id, projectId: project.id } },
      update: { role: "设计师" },
      create: { userId: designer.id, projectId: project.id, role: "设计师" },
    }),
  ]);

  const [tagRole, tagUi, tagCharacter, tagIcon] = await Promise.all([
    prisma.tag.upsert({
      where: { name: "角色" },
      update: {},
      create: { name: "角色" },
    }),
    prisma.tag.upsert({
      where: { name: "界面" },
      update: {},
      create: { name: "界面" },
    }),
    prisma.tag.upsert({
      where: { name: "头像" },
      update: {},
      create: { name: "头像" },
    }),
    prisma.tag.upsert({
      where: { name: "图标" },
      update: {},
      create: { name: "图标" },
    }),
  ]);

  const characterPath = await ensureSeedFile("character-avatar-v1.png");
  const uiPath = await ensureSeedFile("battle-ui-v1.png");

  const characterAsset = await prisma.asset.upsert({
    where: { id: "seed-character-avatar" },
    update: {
      name: "主角头像",
      description: "主角立绘头像，用于任务面板与对话框。",
      type: "图片",
      category: "角色",
      projectId: project.id,
      creatorId: artist.id,
      status: AssetStatus.APPROVED,
      currentVersion: 1,
    },
    create: {
      id: "seed-character-avatar",
      name: "主角头像",
      description: "主角立绘头像，用于任务面板与对话框。",
      type: "图片",
      category: "角色",
      projectId: project.id,
      creatorId: artist.id,
      status: AssetStatus.APPROVED,
      currentVersion: 1,
    },
  });

  const uiAsset = await prisma.asset.upsert({
    where: { id: "seed-battle-ui" },
    update: {
      name: "战斗界面底板",
      description: "战斗 HUD 底板与血条框体资源。",
      type: "图片",
      category: "UI",
      projectId: project.id,
      creatorId: designer.id,
      status: AssetStatus.REVIEWING,
      currentVersion: 1,
    },
    create: {
      id: "seed-battle-ui",
      name: "战斗界面底板",
      description: "战斗 HUD 底板与血条框体资源。",
      type: "图片",
      category: "UI",
      projectId: project.id,
      creatorId: designer.id,
      status: AssetStatus.REVIEWING,
      currentVersion: 1,
    },
  });

  await Promise.all([
    prisma.assetVersion.upsert({
      where: {
        assetId_versionNumber: {
          assetId: characterAsset.id,
          versionNumber: 1,
        },
      },
      update: {
        fileName: "character-avatar-v1.png",
        originalName: "character-avatar-v1.png",
        filePath: characterPath,
        fileSize: Buffer.from(tinyPngBase64, "base64").length,
        mimeType: "image/png",
      },
      create: {
        assetId: characterAsset.id,
        versionNumber: 1,
        fileName: "character-avatar-v1.png",
        originalName: "character-avatar-v1.png",
        filePath: characterPath,
        fileSize: Buffer.from(tinyPngBase64, "base64").length,
        mimeType: "image/png",
      },
    }),
    prisma.assetVersion.upsert({
      where: {
        assetId_versionNumber: {
          assetId: uiAsset.id,
          versionNumber: 1,
        },
      },
      update: {
        fileName: "battle-ui-v1.png",
        originalName: "battle-ui-v1.png",
        filePath: uiPath,
        fileSize: Buffer.from(tinyPngBase64, "base64").length,
        mimeType: "image/png",
      },
      create: {
        assetId: uiAsset.id,
        versionNumber: 1,
        fileName: "battle-ui-v1.png",
        originalName: "battle-ui-v1.png",
        filePath: uiPath,
        fileSize: Buffer.from(tinyPngBase64, "base64").length,
        mimeType: "image/png",
      },
    }),
  ]);

  const tagPairs = [
    { assetId: characterAsset.id, tagId: tagRole.id },
    { assetId: characterAsset.id, tagId: tagCharacter.id },
    { assetId: uiAsset.id, tagId: tagUi.id },
    { assetId: uiAsset.id, tagId: tagIcon.id },
  ];

  for (const pair of tagPairs) {
    await prisma.assetTag.upsert({
      where: {
        assetId_tagId: {
          assetId: pair.assetId,
          tagId: pair.tagId,
        },
      },
      update: {},
      create: pair,
    });
  }

  await prisma.assetComment.deleteMany({
    where: {
      assetId: {
        in: [characterAsset.id, uiAsset.id],
      },
    },
  });

  await prisma.assetActionLog.deleteMany({
    where: {
      assetId: {
        in: [characterAsset.id, uiAsset.id],
      },
    },
  });

  await prisma.notification.deleteMany({
    where: {
      content: {
        in: ["资产“主角头像”已审核通过。", "资产“战斗界面底板”进入审核中，请关注审核意见。"],
      },
    },
  });

  await prisma.assetComment.createMany({
    data: [
      {
        assetId: characterAsset.id,
        userId: reviewer.id,
        content: "头像边缘已经处理干净，可以进入发布准备。",
      },
      {
        assetId: uiAsset.id,
        userId: reviewer.id,
        content: "请再检查血条颜色层级，当前高亮略强。",
      },
    ],
  });

  await prisma.assetActionLog.createMany({
    data: [
      {
        assetId: characterAsset.id,
        userId: artist.id,
        action: "上传资产",
        detail: "创建了主角头像并提交版本 V1。",
      },
      {
        assetId: characterAsset.id,
        userId: reviewer.id,
        action: "审核通过",
        detail: "审核通过，允许进入发布准备阶段。",
      },
      {
        assetId: uiAsset.id,
        userId: designer.id,
        action: "上传资产",
        detail: "创建了战斗界面底板并提交版本 V1。",
      },
    ],
  });

  await prisma.notification.createMany({
    data: [
      {
        userId: artist.id,
        content: "资产“主角头像”已审核通过。",
        status: NotificationStatus.UNREAD,
      },
      {
        userId: designer.id,
        content: "资产“战斗界面底板”进入审核中，请关注审核意见。",
        status: NotificationStatus.UNREAD,
      },
    ],
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    await prisma.$disconnect();
    process.exit(1);
  });
