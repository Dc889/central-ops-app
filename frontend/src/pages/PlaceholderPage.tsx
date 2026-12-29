import { useOutletContext } from "react-router-dom";

// 尚未开发的功能页：只显示菜单正式名称，不放假数据。
export default function PlaceholderPage() {
  const ctx = useOutletContext<{ title?: string } | null>();
  return (
    <div className="page-head">
      <h2 className="page-title">{ctx?.title ?? ""}</h2>
    </div>
  );
}
