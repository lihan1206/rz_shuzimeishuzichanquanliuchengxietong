import { useEffect, useMemo, useState } from "react";
import {
  App as AntdApp,
  Avatar,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Drawer,
  Empty,
  Form,
  Input,
  Layout,
  List,
  Modal,
  Row,
  Select,
  Skeleton,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Timeline,
  Typography,
  Upload,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type { UploadFile } from "antd/es/upload/interface";
import {
  AppstoreOutlined,
  BellOutlined,
  DashboardOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  LogoutOutlined,
  MessageOutlined,
  PlusOutlined,
  ReloadOutlined,
  TeamOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import api, { getErrorMessage } from "./services/api";
import type { Asset, AssetStatus, DashboardOverview, NotificationItem, Project, User } from "./types";

const { Header, Content, Sider } = Layout;
const statusColorMap: Record<AssetStatus, string> = {
  PENDING: "orange",
  REVIEWING: "gold",
  APPROVED: "green",
  REJECTED: "red",
  PUBLISHED: "blue",
};

const roleLabelMap: Record<string, string> = {
  ADMIN: "管理员",
  ARTIST: "美术",
  REVIEWER: "审核员",
  DESIGNER: "设计师",
};

const statusOptions = [
  { label: "待审核", value: "PENDING" },
  { label: "审核中", value: "REVIEWING" },
  { label: "已通过", value: "APPROVED" },
  { label: "已拒绝", value: "REJECTED" },
  { label: "已发布", value: "PUBLISHED" },
];

interface LoginValues {
  username: string;
  password: string;
}

interface CreateAssetValues {
  name: string;
  description: string;
  category: string;
  projectId: string;
  tags: string[];
}

function formatTime(value?: string) {
  return value ? dayjs(value).format("YYYY-MM-DD HH:mm") : "-";
}

export default function PlatformApp() {
  const { message, modal } = AntdApp.useApp();
  const [loginForm] = Form.useForm<LoginValues>();
  const [createForm] = Form.useForm<CreateAssetValues>();
  const [commentForm] = Form.useForm<{ content: string }>();
  const [statusForm] = Form.useForm<{ status: AssetStatus; comment?: string }>();
  const [initialized, setInitialized] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState<"dashboard" | "assets" | "projects" | "notifications">("dashboard");
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [recommendations, setRecommendations] = useState<Asset[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [latestAssets, setLatestAssets] = useState<Asset[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [overview, setOverview] = useState<DashboardOverview>({
    projectsCount: 0,
    assetsCount: 0,
    pendingCount: 0,
    unreadCount: 0,
  });
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [assetFileList, setAssetFileList] = useState<UploadFile[]>([]);
  const [versionFileList, setVersionFileList] = useState<UploadFile[]>([]);
  const [activeNav, setActiveNav] = useState<"overview" | "filters" | "assets" | "team">("overview");
  const [filters, setFilters] = useState({
    keyword: "",
    projectId: "",
    status: "",
    type: "",
    category: "",
  });

  const token = localStorage.getItem("platform-token");
  const unreadCount = notifications.filter((item) => item.status === "UNREAD").length;
  const canReview = currentUser?.role === "ADMIN" || currentUser?.role === "REVIEWER";

  const projectOptions = useMemo(
    () => projects.map((project) => ({ label: project.name, value: project.id })),
    [projects],
  );

  const navItems = [
    { key: "dashboard" as const, label: "概览看板", desc: "平台总览与核心指标", icon: <DashboardOutlined /> },
    { key: "assets" as const, label: "资产工作区", desc: "筛选、表格与资产详情", icon: <AppstoreOutlined /> },
    { key: "projects" as const, label: "项目管理", desc: "项目列表与资源分布", icon: <FolderOpenOutlined /> },
    { key: "notifications" as const, label: "通知中心", desc: "消息提醒与协同处理", icon: <BellOutlined /> },
  ];

  const pageMetaMap = {
    dashboard: {
      title: "概览看板",
      description: "查看项目、资产、待处理任务和最近活跃内容。",
      tag: canReview ? "审核工作台" : "创作协同工作台",
    },
    assets: {
      title: "资产工作区",
      description: "管理资产筛选、批量查看、详情抽屉和版本协同。",
      tag: "资产管理",
    },
    projects: {
      title: "项目管理",
      description: "按项目查看资源分布、描述信息和相关资产。",
      tag: "项目视图",
    },
    notifications: {
      title: "通知中心",
      description: "集中处理系统提醒、审核通知和协同消息。",
      tag: "消息协同",
    },
  } as const;

  const projectsWithAssets = useMemo(
    () =>
      projects.map((project) => ({
        ...project,
        assetCount: assets.filter((asset) => asset.project?.id === project.id).length,
        pendingCount: assets.filter(
          (asset) =>
            asset.project?.id === project.id && (asset.status === "PENDING" || asset.status === "REVIEWING"),
        ).length,
      })),
    [projects, assets],
  );

  const tableColumns: ColumnsType<Asset> = [
    {
      title: "资产名称",
      dataIndex: "name",
      key: "name",
      render: (_value, record) => (
        <div>
          <Typography.Link onClick={() => void openAsset(record.id)}>{record.name}</Typography.Link>
          <div className="mt-1 text-xs text-slate-500">{record.description}</div>
        </div>
      ),
    },
    {
      title: "所属项目",
      key: "project",
      render: (_value, record) => record.project?.name || "-",
    },
    {
      title: "分类",
      dataIndex: "category",
      key: "category",
    },
    {
      title: "标签",
      key: "tags",
      render: (_value, record) => (
        <Space wrap>
          {record.tags.length > 0
            ? record.tags.map((tag) => (
                <Tag key={tag} color="blue">
                  {tag}
                </Tag>
              ))
            : "-"}
        </Space>
      ),
    },
    {
      title: "状态",
      key: "status",
      render: (_value, record) => <Tag color={statusColorMap[record.status]}>{record.statusLabel}</Tag>,
    },
    {
      title: "版本",
      key: "version",
      render: (_value, record) => `V${record.currentVersion}`,
    },
    {
      title: "更新时间",
      key: "updatedAt",
      render: (_value, record) => formatTime(record.updatedAt),
    },
  ];

  async function fetchSession() {
    if (!token) {
      setInitialized(true);
      return;
    }

    try {
      const { data } = await api.get("/auth/me");
      setCurrentUser(data.user);
      await loadDashboardData();
    } catch {
      localStorage.removeItem("platform-token");
      setCurrentUser(null);
    } finally {
      setInitialized(true);
    }
  }

  async function loadDashboardData(nextFilters = filters) {
    setPageLoading(true);
    try {
      const [dashboardRes, assetsRes, projectsRes, usersRes, notificationsRes, tagsRes] = await Promise.all([
        api.get("/dashboard"),
        api.get("/assets", { params: nextFilters }),
        api.get("/projects"),
        api.get("/users"),
        api.get("/notifications"),
        api.get("/tags"),
      ]);

      setOverview(dashboardRes.data.overview);
      setLatestAssets(dashboardRes.data.latestAssets);
      setAssets(assetsRes.data.items);
      setProjects(projectsRes.data.items);
      setUsers(usersRes.data.items);
      setNotifications(notificationsRes.data.items);
      setTagOptions(tagsRes.data.items.map((item: { id: string; name: string }) => item.name));
    } catch (error) {
      message.error(getErrorMessage(error));
    } finally {
      setPageLoading(false);
    }
  }

  async function openAsset(assetId: string) {
    setDrawerLoading(true);
    try {
      const { data } = await api.get(`/assets/${assetId}`);
      setSelectedAsset(data.item);
      setRecommendations(data.recommendations);
      statusForm.setFieldsValue({
        status: data.item.status,
      });
    } catch (error) {
      message.error(getErrorMessage(error));
    } finally {
      setDrawerLoading(false);
    }
  }

  async function handleLogin(values: LoginValues) {
    setAuthLoading(true);
    try {
      const { data } = await api.post("/auth/login", values);
      localStorage.setItem("platform-token", data.token);
      setCurrentUser(data.user);
      message.success("登录成功");
      await loadDashboardData();
    } catch (error) {
      message.error(getErrorMessage(error));
    } finally {
      setAuthLoading(false);
      setInitialized(true);
    }
  }

  async function handleCreateAsset() {
    try {
      const values = await createForm.validateFields();
      if (assetFileList.length === 0 || !assetFileList[0].originFileObj) {
        message.warning("请先选择要上传的资产文件");
        return;
      }

      const formData = new FormData();
      formData.append("name", values.name);
      formData.append("description", values.description);
      formData.append("category", values.category);
      formData.append("projectId", values.projectId);
      formData.append("tags", values.tags.join(","));
      formData.append("file", assetFileList[0].originFileObj);

      await api.post("/assets", formData);
      message.success("资产上传成功");
      setCreateModalOpen(false);
      createForm.resetFields();
      setAssetFileList([]);
      await loadDashboardData();
    } catch (error) {
      if (error instanceof Error && error.message.includes("validation")) {
        return;
      }
      message.error(getErrorMessage(error));
    }
  }

  async function handleStatusUpdate() {
    if (!selectedAsset) return;
    try {
      const values = await statusForm.validateFields();
      const { data } = await api.patch(`/assets/${selectedAsset.id}/status`, values);
      message.success(data.message);
      await loadDashboardData();
      await openAsset(selectedAsset.id);
    } catch (error) {
      if (error instanceof Error && error.message.includes("validation")) {
        return;
      }
      message.error(getErrorMessage(error));
    }
  }

  async function handleAddComment() {
    if (!selectedAsset) return;
    try {
      const values = await commentForm.validateFields();
      const { data } = await api.post(`/assets/${selectedAsset.id}/comments`, values);
      message.success(data.message);
      commentForm.resetFields();
      await openAsset(selectedAsset.id);
    } catch (error) {
      message.error(getErrorMessage(error));
    }
  }

  async function handleUploadVersion() {
    if (!selectedAsset) return;
    if (versionFileList.length === 0 || !versionFileList[0].originFileObj) {
      message.warning("请先选择新版本文件");
      return;
    }

    try {
      const formData = new FormData();
      formData.append("file", versionFileList[0].originFileObj);
      const { data } = await api.post(`/assets/${selectedAsset.id}/versions`, formData);
      message.success(data.message);
      setVersionFileList([]);
      await loadDashboardData();
      await openAsset(selectedAsset.id);
    } catch (error) {
      message.error(getErrorMessage(error));
    }
  }

  function handleDeleteAsset(asset: Asset) {
    modal.confirm({
      title: "删除资产确认",
      content: `确定删除资产“${asset.name}”吗？删除后文件、版本记录和评论都会被移除。`,
      okText: "确认删除",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const { data } = await api.delete(`/assets/${asset.id}`);
          message.success(data.message);
          setSelectedAsset(null);
          await loadDashboardData();
        } catch (error) {
          message.error(getErrorMessage(error));
        }
      },
    });
  }

  async function handleMarkNotification(item: NotificationItem) {
    try {
      await api.patch(`/notifications/${item.id}/read`);
      await loadDashboardData();
    } catch (error) {
      message.error(getErrorMessage(error));
    }
  }

  useEffect(() => {
    void fetchSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!initialized) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spin size="large" tip="正在初始化平台..." />
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Card className="glass-card w-full max-w-md rounded-[28px] border-0">
          <div className="mb-8 text-center">
            <Typography.Title level={2} className="!mb-2">
              数字美术资产全流程协同管理智能平台
            </Typography.Title>

          </div>
          <Form<LoginValues> form={loginForm} layout="vertical" onFinish={handleLogin}>
            <Form.Item label="用户名" name="username" rules={[{ required: true, message: "请输入用户名" }]}>
              <Input placeholder="请输入用户名，如 admin" size="large" />
            </Form.Item>
            <Form.Item label="密码" name="password" rules={[{ required: true, message: "请输入密码" }]}>
              <Input.Password placeholder="请输入密码" size="large" />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" className="w-full" loading={authLoading}>
              登录平台
            </Button>
          </Form>
          <Divider />

        </Card>
      </div>
    );
  }

  return (
    <Layout className="min-h-screen bg-transparent">
      <Sider
        width={280}
        className="!bg-slate-950/95 !text-white border-r border-slate-800"
        style={{ minHeight: "100vh", position: "sticky", top: 0, left: 0 }}
      >
        <div className="flex h-full flex-col px-5 py-6">
          <div className="rounded-[28px] border border-white/10 bg-white/5 px-5 py-5">
            <Typography.Text className="text-[11px] uppercase tracking-[0.28em] !text-slate-400">
              Workspace
            </Typography.Text>
            <Typography.Title level={4} className="!mb-2 !mt-3 !text-white">
              数字美术资产全流程协同管理智能平台
            </Typography.Title>
           
          </div>

          <div className="mt-6 space-y-2">
            {navItems.map((item) => {
              const active = currentPage === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setCurrentPage(item.key);
                    if (item.key === "notifications") {
                      setNotificationOpen(false);
                    }
                  }}
                  className={`relative w-full overflow-hidden rounded-2xl border px-4 py-4 text-left transition-all ${
                    active
                      ? "border-sky-400/30 bg-sky-500/15 text-white shadow-lg shadow-sky-950/40"
                      : "border-white/5 bg-white/5 text-slate-300 hover:border-white/10 hover:bg-white/10"
                  }`}
                >
                  <span
                    className={`absolute inset-y-3 left-0 w-1 rounded-r-full transition-all ${
                      active ? "bg-sky-300" : "bg-transparent"
                    }`}
                  />
                  <div className="mb-2 text-lg">{item.icon}</div>
                  <div className="text-sm font-semibold">{item.label}</div>
                  <div className={`mt-1 text-xs ${active ? "text-sky-100/80" : "text-slate-500"}`}>{item.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="mt-6 rounded-[28px] border border-white/10 bg-[#111827] px-4 py-4">
            <div className="flex items-center gap-3">
              <Avatar size={44}>{currentUser.name.slice(0, 1)}</Avatar>
              <div>
                <div className="font-semibold text-white">{currentUser.name}</div>
                <div className="text-xs text-slate-400">{roleLabelMap[currentUser.role]}</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-white/5 px-3 py-3">
                <div className="text-xs text-slate-400">项目</div>
                <div className="mt-1 text-xl font-bold text-white">{overview.projectsCount}</div>
              </div>
              <div className="rounded-2xl bg-white/5 px-3 py-3">
                <div className="text-xs text-slate-400">未读</div>
                <div className="mt-1 text-xl font-bold text-white">{unreadCount}</div>
              </div>
            </div>
          </div>

          <div className="mt-auto space-y-3 pt-6">
            <Badge count={unreadCount} offset={[-6, 6]}>
              <Button
                block
                size="large"
                icon={<BellOutlined />}
                onClick={() => {
                  setCurrentPage("notifications");
                  setNotificationOpen(true);
                }}
              >
                通知中心
              </Button>
            </Badge>
            <Button block size="large" type="primary" icon={<PlusOutlined />} onClick={() => setCreateModalOpen(true)}>
              新建并上传资产
            </Button>
            <Button
              block
              size="large"
              icon={<LogoutOutlined />}
              onClick={() => {
                localStorage.removeItem("platform-token");
                setCurrentUser(null);
                setSelectedAsset(null);
              }}
            >
              退出登录
            </Button>
          </div>
        </div>
      </Sider>

      <Layout>
        <Header className="flex h-auto items-center justify-between border-b border-white/50 bg-white/80 px-6 py-4 backdrop-blur-xl">
          <div>
            <Typography.Title level={3} className="!mb-1">
              {pageMetaMap[currentPage].title}
            </Typography.Title>
            <Typography.Text type="secondary">
              {pageMetaMap[currentPage].description}
            </Typography.Text>
          </div>
          <div className="flex items-center gap-3">
            <Tag color={canReview ? "gold" : "blue"} className="rounded-full px-3 py-1 text-sm">
              {pageMetaMap[currentPage].tag}
            </Tag>
            <Typography.Text type="secondary">资产 {overview.assetsCount} / 待处理 {overview.pendingCount}</Typography.Text>
          </div>
        </Header>

        <Content className="h-screen overflow-y-auto p-6">
          {currentPage === "dashboard" ? (
            <Space direction="vertical" size={20} className="w-full">
              <Row gutter={[16, 16]}>
                <Col xs={24} md={12} xl={6}>
                  <Card className="glass-card rounded-3xl border-0">
                    <Statistic title="项目数量" value={overview.projectsCount} />
                  </Card>
                </Col>
                <Col xs={24} md={12} xl={6}>
                  <Card className="glass-card rounded-3xl border-0">
                    <Statistic title="资产总量" value={overview.assetsCount} />
                  </Card>
                </Col>
                <Col xs={24} md={12} xl={6}>
                  <Card className="glass-card rounded-3xl border-0">
                    <Statistic title="待处理资产" value={overview.pendingCount} />
                  </Card>
                </Col>
                <Col xs={24} md={12} xl={6}>
                  <Card className="glass-card rounded-3xl border-0">
                    <Statistic title="未读通知" value={overview.unreadCount} />
                  </Card>
                </Col>
              </Row>
              <Row gutter={[16, 16]}>
                <Col xs={24} xl={14}>
                  <Card className="glass-card rounded-3xl border-0" title="最近活跃资产">
                    <List
                      locale={{ emptyText: "暂无最近活跃资产" }}
                      dataSource={latestAssets}
                      renderItem={(item) => (
                        <List.Item
                          className="cursor-pointer"
                          actions={[
                            <Button type="link" onClick={() => void openAsset(item.id)} key={item.id}>
                              查看详情
                            </Button>,
                          ]}
                        >
                          <List.Item.Meta
                            avatar={<Avatar>{item.name.slice(0, 1)}</Avatar>}
                            title={item.name}
                            description={`${item.project?.name || "-"} · ${item.statusLabel} · ${formatTime(item.updatedAt)}`}
                          />
                        </List.Item>
                      )}
                    />
                  </Card>
                </Col>
                <Col xs={24} xl={10}>
                  <Card className="glass-card rounded-3xl border-0" title="通知摘要">
                    <List
                      locale={{ emptyText: "暂无通知" }}
                      dataSource={notifications.slice(0, 6)}
                      renderItem={(item) => (
                        <List.Item
                          actions={[
                            item.status === "UNREAD" ? (
                              <Button type="link" onClick={() => void handleMarkNotification(item)} key={item.id}>
                                标记已读
                              </Button>
                            ) : null,
                          ]}
                        >
                          <List.Item.Meta
                            avatar={<Badge dot={item.status === "UNREAD"} />}
                            title={item.content}
                            description={formatTime(item.createdAt)}
                          />
                        </List.Item>
                      )}
                    />
                  </Card>
                </Col>
              </Row>
              <Row gutter={[16, 16]}>
                <Col xs={24} xl={12}>
                  <Card className="glass-card rounded-3xl border-0" title="项目总览">
                    <List
                      locale={{ emptyText: "暂无项目" }}
                      dataSource={projectsWithAssets}
                      renderItem={(project) => (
                        <List.Item actions={[<Tag key={project.id}>{project.assetCount} 个资产</Tag>]}>
                          <List.Item.Meta title={project.name} description={project.description || "暂无项目描述"} />
                        </List.Item>
                      )}
                    />
                  </Card>
                </Col>
                <Col xs={24} xl={12}>
                  <Card className="glass-card rounded-3xl border-0" title="团队成员">
                    <List
                      size="small"
                      dataSource={users}
                      renderItem={(item) => (
                        <List.Item>
                          <Space>
                            <Avatar>{item.name.slice(0, 1)}</Avatar>
                            <div>
                              <div>{item.name}</div>
                              <Typography.Text type="secondary">{roleLabelMap[item.role]}</Typography.Text>
                            </div>
                          </Space>
                        </List.Item>
                      )}
                    />
                  </Card>
                </Col>
              </Row>
            </Space>
          ) : null}

          {currentPage === "assets" ? (
            <Space direction="vertical" size={20} className="w-full">
              <Card className="glass-card rounded-3xl border-0" title="资产筛选">
                <Row gutter={[12, 12]}>
                  <Col xs={24} md={8} xl={6}>
                    <Input.Search
                      allowClear
                      placeholder="搜索资产名称、描述或标签"
                      onSearch={(value) => {
                        const next = { ...filters, keyword: value };
                        setFilters(next);
                        void loadDashboardData(next);
                      }}
                    />
                  </Col>
                  <Col xs={24} md={8} xl={5}>
                    <Select
                      allowClear
                      className="w-full"
                      placeholder="筛选项目"
                      options={projectOptions}
                      onChange={(value) => {
                        const next = { ...filters, projectId: value || "" };
                        setFilters(next);
                        void loadDashboardData(next);
                      }}
                    />
                  </Col>
                  <Col xs={24} md={8} xl={4}>
                    <Select
                      allowClear
                      className="w-full"
                      placeholder="筛选状态"
                      options={statusOptions}
                      onChange={(value) => {
                        const next = { ...filters, status: value || "" };
                        setFilters(next);
                        void loadDashboardData(next);
                      }}
                    />
                  </Col>
                  <Col xs={24} md={8} xl={4}>
                    <Select
                      allowClear
                      className="w-full"
                      placeholder="筛选类型"
                      options={[
                        { label: "图片", value: "图片" },
                        { label: "模型", value: "模型" },
                        { label: "视频", value: "视频" },
                        { label: "贴图", value: "贴图" },
                        { label: "其他", value: "其他" },
                      ]}
                      onChange={(value) => {
                        const next = { ...filters, type: value || "" };
                        setFilters(next);
                        void loadDashboardData(next);
                      }}
                    />
                  </Col>
                  <Col xs={24} md={8} xl={5}>
                    <Input
                      allowClear
                      placeholder="输入分类后回车筛选"
                      onPressEnter={(event) => {
                        const next = { ...filters, category: event.currentTarget.value };
                        setFilters(next);
                        void loadDashboardData(next);
                      }}
                    />
                  </Col>
                </Row>
              </Card>

              <Row gutter={[16, 16]}>
                <Col xs={24} xl={16}>
                  <Card
                    className="glass-card rounded-3xl border-0"
                    title="资产列表"
                    extra={
                      <Button icon={<ReloadOutlined />} onClick={() => void loadDashboardData()}>
                        刷新数据
                      </Button>
                    }
                  >
                    {pageLoading ? (
                      <Skeleton active paragraph={{ rows: 8 }} />
                    ) : (
                      <Table
                        columns={tableColumns}
                        dataSource={assets}
                        rowKey="id"
                        pagination={{ pageSize: 6 }}
                        scroll={{ x: 900 }}
                      />
                    )}
                  </Card>
                </Col>

                <Col xs={24} xl={8}>
                  <Card className="glass-card rounded-3xl border-0" title="最近活跃资产">
                    <List
                      locale={{ emptyText: "暂无最近活跃资产" }}
                      dataSource={latestAssets}
                      renderItem={(item) => (
                        <List.Item
                          className="cursor-pointer"
                          actions={[
                            <Button type="link" onClick={() => void openAsset(item.id)} key={item.id}>
                              查看详情
                            </Button>,
                          ]}
                        >
                          <List.Item.Meta
                            avatar={<Avatar>{item.name.slice(0, 1)}</Avatar>}
                            title={item.name}
                            description={`${item.project?.name || "-"} · ${item.statusLabel} · ${formatTime(item.updatedAt)}`}
                          />
                        </List.Item>
                      )}
                    />
                  </Card>
                </Col>
              </Row>
            </Space>
          ) : null}

          {currentPage === "projects" ? (
            <Row gutter={[16, 16]}>
              {projectsWithAssets.map((project) => (
                <Col xs={24} md={12} xl={8} key={project.id}>
                  <Card className="glass-card h-full rounded-3xl border-0">
                    <div className="mb-4 flex items-start justify-between gap-3">
                      <div>
                        <Typography.Title level={4} className="!mb-1">
                          {project.name}
                        </Typography.Title>
                        <Typography.Text type="secondary">
                          {project.description || "暂无项目描述"}
                        </Typography.Text>
                      </div>
                      <Tag color="blue">{project.assetCount} 个资产</Tag>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-slate-50 px-4 py-4">
                        <div className="text-xs text-slate-400">待处理</div>
                        <div className="mt-2 text-2xl font-bold text-slate-900">{project.pendingCount}</div>
                      </div>
                      <div className="rounded-2xl bg-slate-50 px-4 py-4">
                        <div className="text-xs text-slate-400">已归档</div>
                        <div className="mt-2 text-2xl font-bold text-slate-900">
                          {Math.max(project.assetCount - project.pendingCount, 0)}
                        </div>
                      </div>
                    </div>
                    <Divider />
                    <List
                      size="small"
                      locale={{ emptyText: "项目下暂无资产" }}
                      dataSource={assets.filter((asset) => asset.project?.id === project.id).slice(0, 4)}
                      renderItem={(asset) => (
                        <List.Item
                          actions={[
                            <Button type="link" onClick={() => void openAsset(asset.id)} key={asset.id}>
                              查看
                            </Button>,
                          ]}
                        >
                          <List.Item.Meta title={asset.name} description={`${asset.category} · ${asset.statusLabel}`} />
                        </List.Item>
                      )}
                    />
                  </Card>
                </Col>
              ))}
            </Row>
          ) : null}

          {currentPage === "notifications" ? (
            <Row gutter={[16, 16]}>
              <Col xs={24} xl={16}>
                <Card className="glass-card rounded-3xl border-0" title="全部通知">
                  <List
                    dataSource={notifications}
                    locale={{ emptyText: "暂无通知" }}
                    renderItem={(item) => (
                      <List.Item
                        actions={[
                          item.status === "UNREAD" ? (
                            <Button type="link" onClick={() => void handleMarkNotification(item)} key={item.id}>
                              标记已读
                            </Button>
                          ) : null,
                        ]}
                      >
                        <List.Item.Meta
                          avatar={<Badge dot={item.status === "UNREAD"} />}
                          title={item.content}
                          description={formatTime(item.createdAt)}
                        />
                      </List.Item>
                    )}
                  />
                </Card>
              </Col>
              <Col xs={24} xl={8}>
                <Card className="glass-card rounded-3xl border-0" title="团队协同成员">
                  <List
                    size="small"
                    dataSource={users}
                    renderItem={(item) => (
                      <List.Item>
                        <Space>
                          <Avatar>{item.name.slice(0, 1)}</Avatar>
                          <div>
                            <div>{item.name}</div>
                            <Typography.Text type="secondary">{roleLabelMap[item.role]}</Typography.Text>
                          </div>
                        </Space>
                      </List.Item>
                    )}
                  />
                </Card>
              </Col>
            </Row>
          ) : null}
        </Content>
      </Layout>

      <Modal
        title="新建资产并上传"
        open={createModalOpen}
        onOk={() => void handleCreateAsset()}
        onCancel={() => setCreateModalOpen(false)}
        okText="提交资产"
        cancelText="取消"
        width={760}
      >
        <Form<CreateAssetValues> form={createForm} layout="vertical">
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="资产名称" name="name" rules={[{ required: true, message: "请输入资产名称" }]}>
                <Input placeholder="例如：主角头像" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="所属项目" name="projectId" rules={[{ required: true, message: "请选择所属项目" }]}>
                <Select placeholder="请选择项目" options={projectOptions} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="资产分类" name="category" rules={[{ required: true, message: "请输入资产分类" }]}>
                <Input placeholder="例如：角色、UI、特效" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="资产标签" name="tags" rules={[{ required: true, message: "请至少填写一个标签" }]}>
                <Select mode="tags" placeholder="输入后回车，可创建新标签" options={tagOptions.map((tag) => ({ label: tag, value: tag }))} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="资产描述" name="description" rules={[{ required: true, message: "请输入资产描述" }]}>
            <Input.TextArea rows={4} placeholder="说明该资产用途、风格、适用模块等信息" />
          </Form.Item>
          <Form.Item label="资产文件">
            <Upload.Dragger
              multiple={false}
              maxCount={1}
              beforeUpload={() => false}
              fileList={assetFileList}
              onChange={({ fileList }) => setAssetFileList(fileList)}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">拖拽文件到此处，或点击选择文件</p>
              <p className="ant-upload-hint">支持图片、模型、视频、贴图等常见数字美术资产格式</p>
            </Upload.Dragger>
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        title={selectedAsset ? `资产详情：${selectedAsset.name}` : "资产详情"}
        open={Boolean(selectedAsset) || drawerLoading}
        onClose={() => setSelectedAsset(null)}
        width={720}
      >
        {drawerLoading || !selectedAsset ? (
          <Skeleton active paragraph={{ rows: 10 }} />
        ) : (
          <Space direction="vertical" size={20} className="w-full">
            <Descriptions bordered column={1} size="small">
              <Descriptions.Item label="所属项目">{selectedAsset.project?.name || "-"}</Descriptions.Item>
              <Descriptions.Item label="创建人">{selectedAsset.creator?.name || "-"}</Descriptions.Item>
              <Descriptions.Item label="当前状态">
                <Tag color={statusColorMap[selectedAsset.status]}>{selectedAsset.statusLabel}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="标签">
                <Space wrap>
                  {selectedAsset.tags.map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="资产描述">{selectedAsset.description}</Descriptions.Item>
            </Descriptions>

            {selectedAsset.previewUrl ? (
              <Card size="small" title="图片预览" className="rounded-2xl">
                <img
                  src={selectedAsset.previewUrl}
                  alt={selectedAsset.name}
                  className="max-h-72 w-full rounded-2xl object-contain bg-slate-100 p-2"
                />
              </Card>
            ) : null}

            <Card size="small" title="快速操作" className="rounded-2xl">
              <Space wrap>
                {canReview ? (
                  <Button type="primary" icon={<UploadOutlined />} onClick={() => void handleStatusUpdate()}>
                    提交状态更新
                  </Button>
                ) : null}
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => handleDeleteAsset(selectedAsset)}
                  disabled={currentUser?.role !== "ADMIN" && currentUser?.id !== selectedAsset.creator?.id}
                >
                  删除资产
                </Button>
                {selectedAsset.latestVersion ? (
                  <Button href={selectedAsset.latestVersion.filePath} target="_blank">
                    下载最新版本
                  </Button>
                ) : null}
              </Space>
              {canReview ? (
                <Form form={statusForm} layout="vertical" className="mt-4">
                  <Row gutter={12}>
                    <Col span={10}>
                      <Form.Item label="目标状态" name="status" rules={[{ required: true, message: "请选择状态" }]}>
                        <Select options={statusOptions} />
                      </Form.Item>
                    </Col>
                    <Col span={14}>
                      <Form.Item label="审核备注" name="comment">
                        <Input placeholder="可填写审核意见或发布说明" />
                      </Form.Item>
                    </Col>
                  </Row>
                </Form>
              ) : null}
            </Card>

            <Card size="small" title="版本更新" className="rounded-2xl">
              <Upload
                maxCount={1}
                beforeUpload={() => false}
                fileList={versionFileList}
                onChange={({ fileList }) => setVersionFileList(fileList)}
              >
                <Button icon={<UploadOutlined />}>选择新版本文件</Button>
              </Upload>
              <Button className="mt-3" type="primary" onClick={() => void handleUploadVersion()}>
                上传新版本
              </Button>
            </Card>

            <Tabs
              items={[
                {
                  key: "versions",
                  label: "版本记录",
                  children: (
                    <List
                      dataSource={selectedAsset.versions}
                      locale={{ emptyText: "暂无版本记录" }}
                      renderItem={(item) => (
                        <List.Item
                          actions={[
                            <Button type="link" href={item.filePath} target="_blank" key={item.id}>
                              下载
                            </Button>,
                          ]}
                        >
                          <List.Item.Meta
                            title={`V${item.versionNumber} · ${item.originalName}`}
                            description={`${item.mimeType} · ${formatTime(item.createdAt)}`}
                          />
                        </List.Item>
                      )}
                    />
                  ),
                },
                {
                  key: "comments",
                  label: "评论协同",
                  children: (
                    <Space direction="vertical" className="w-full">
                      <Form form={commentForm} layout="vertical">
                        <Form.Item
                          label="新增评论"
                          name="content"
                          rules={[{ required: true, message: "请输入评论内容" }]}
                        >
                          <Input.TextArea rows={3} placeholder="例如：贴图高光偏亮，建议再压暗一点" />
                        </Form.Item>
                        <Button type="primary" icon={<MessageOutlined />} onClick={() => void handleAddComment()}>
                          提交评论
                        </Button>
                      </Form>
                      <List
                        locale={{ emptyText: "暂无评论" }}
                        dataSource={selectedAsset.comments}
                        renderItem={(item) => (
                          <List.Item>
                            <List.Item.Meta
                              avatar={<Avatar>{item.user.name.slice(0, 1)}</Avatar>}
                              title={`${item.user.name} · ${roleLabelMap[item.user.role]}`}
                              description={
                                <div>
                                  <div>{item.content}</div>
                                  <div className="mt-1 text-xs text-slate-400">{formatTime(item.createdAt)}</div>
                                </div>
                              }
                            />
                          </List.Item>
                        )}
                      />
                    </Space>
                  ),
                },
                {
                  key: "logs",
                  label: "状态轨迹",
                  children: (
                    <Timeline
                      items={selectedAsset.actionLogs.map((item) => ({
                        children: `${item.user.name} · ${item.action} · ${item.detail} · ${formatTime(item.createdAt)}`,
                      }))}
                    />
                  ),
                },
                {
                  key: "related",
                  label: "相似推荐",
                  children:
                    recommendations.length > 0 ? (
                      <List
                        dataSource={recommendations}
                        renderItem={(item) => (
                          <List.Item
                            actions={[
                              <Button type="link" onClick={() => void openAsset(item.id)} key={item.id}>
                                查看
                              </Button>,
                            ]}
                          >
                            <List.Item.Meta
                              title={item.name}
                              description={`${item.category} · ${item.tags.join(" / ")}`}
                            />
                          </List.Item>
                        )}
                      />
                    ) : (
                      <Empty description="暂无相似资产推荐" />
                    ),
                },
              ]}
            />
          </Space>
        )}
      </Drawer>

      <Drawer title="通知中心" open={notificationOpen} onClose={() => setNotificationOpen(false)} width={420}>
        <List
          dataSource={notifications}
          locale={{ emptyText: "暂无通知" }}
          renderItem={(item) => (
            <List.Item
              actions={[
                item.status === "UNREAD" ? (
                  <Button type="link" onClick={() => void handleMarkNotification(item)} key={item.id}>
                    标记已读
                  </Button>
                ) : null,
              ]}
            >
              <List.Item.Meta
                avatar={<Badge dot={item.status === "UNREAD"} />}
                title={item.content}
                description={formatTime(item.createdAt)}
              />
            </List.Item>
          )}
        />
      </Drawer>
    </Layout>
  );
}
