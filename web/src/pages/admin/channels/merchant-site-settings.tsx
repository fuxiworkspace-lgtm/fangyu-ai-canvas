import { useState } from "react";
import { Alert, Button, Form, Input, Spin } from "antd";
import { useQuery } from "@tanstack/react-query";
import { AdminModal } from "../ui/overlays";
import { getWebsiteMerchantConfig, saveWebsiteMerchantConfig, testWebsiteMerchantCatalog, type ChannelWebsite } from "@/services/api/channel-websites";

export function MerchantSiteSettings({ website }: { website: ChannelWebsite }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button onClick={() => setOpen(true)}>商家挂牌接口</Button>
            {open && <MerchantSiteDialog website={website} close={() => setOpen(false)} />}
        </>
    );
}

function MerchantSiteDialog({ website, close }: { website: ChannelWebsite; close: () => void }) {
    const query = useQuery({ queryKey: ["merchant-site-config", website.id, website.baseUrl], queryFn: () => getWebsiteMerchantConfig(website.id), retry: false });
    const [edited, setEdited] = useState<string>();
    const [model, setModel] = useState("");
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<{ type: "success" | "info" | "error"; text: string }>();
    const endpoint = edited ?? query.data?.endpoint ?? "";
    const changed = endpoint.trim() !== (query.data?.endpoint ?? "");
    const run = async (test: boolean) => {
        setBusy(true);
        setNotice(undefined);
        try {
            if (test) {
                const result = await testWebsiteMerchantCatalog(website.id, model.trim());
                setNotice(
                    result.unsupported
                        ? { type: "info", text: "当前地址没有公开挂牌。导入模型后，可在「标记商家渠道」中手动填写商家名称和来源链接。" }
                        : { type: "success", text: result.items.length ? `接口可用，本页匹配 ${result.items.length} 条挂牌。` : "接口可用，该型号本页暂无匹配挂牌。" },
                );
            } else {
                await saveWebsiteMerchantConfig(website.id, endpoint.trim());
                await query.refetch();
                setEdited(undefined);
                setNotice({ type: "success", text: "挂牌接口已保存" });
            }
        } catch (e) {
            setNotice({ type: "error", text: e instanceof Error ? e.message : "请求失败，请重试" });
        } finally {
            setBusy(false);
        }
    };
    return (
        <AdminModal open title={website.name + " · 商家挂牌接口"} footer={null} onCancel={() => !busy && close()} width={620}>
            {query.isPending ? (
                <Spin />
            ) : query.isError ? (
                <Alert type="error" title="读取网站设置失败" action={<Button onClick={() => void query.refetch()}>重试</Button>} />
            ) : (
                <Form layout="vertical">
                    <Form.Item label="公开挂牌接口" extra="留空会自动查询常用挂牌路径。网站另有兼容接口时，填写 HTTPS 地址或同站路径。">
                        <Input
                            aria-label="公开挂牌接口"
                            disabled={busy}
                            value={endpoint}
                            placeholder="/api/marketplace/public/channels/search"
                            onChange={(e) => {
                                setEdited(e.target.value);
                                setNotice(undefined);
                            }}
                        />
                    </Form.Item>
                    <Button disabled={busy || !changed} onClick={() => void run(false)}>
                        保存接口
                    </Button>
                    <Form.Item className="mt-4" label="测试上游型号" extra="填写原站模型 ID 即可检查已保存的接口，无需添加 Key 分组。">
                        <Input
                            aria-label="测试上游型号"
                            disabled={busy}
                            value={model}
                            placeholder="请输入上游模型 ID"
                            onChange={(e) => {
                                setModel(e.target.value);
                                setNotice(undefined);
                            }}
                        />
                    </Form.Item>
                    <Button type="primary" disabled={busy || changed || !model.trim()} onClick={() => void run(true)}>
                        测试挂牌接口
                    </Button>
                    {notice && <Alert className="mt-3" showIcon type={notice.type} title={notice.text} />}
                </Form>
            )}
        </AdminModal>
    );
}
