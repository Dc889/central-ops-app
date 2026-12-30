import { render, screen, waitFor } from "@testing-library/react";
import { installFetch, calls } from "../../test/mockApi";
import AlertMetricChart from "./AlertMetricChart";
import { fetchSeries } from "./MetricChart";

afterEach(() => vi.unstubAllGlobals());

describe("告警曲线卡槽筛选", () => {
  it.each([
    ["2", undefined, { slot_no: "2" }],
    ["CARD000002", undefined, { card_id: "CARD000002" }],
    ["2", 3, { slot_no: "3" }],
    ["CARD000002", 2, { slot_no: "2", card_id: "CARD000002" }],
    [null, undefined, {}],
  ])("cardId=%s slotNo=%s", async (cardId, slotNo, expected) => {
    installFetch({ "GET /api/v1/mon/series": () => ({ status: 200, code: "OK", data: { points: [{ ts: 1, value: 92 }] } }) });
    render(<AlertMetricChart ciId="HOST000004" metricCode="accel_temp" cardId={cardId} slotNo={slotNo} />);
    await screen.findByRole("img", { name: "指标曲线" });
    expect(Object.fromEntries(calls[0].query)).toEqual({ metric_code: "accel_temp", ci_id: "HOST000004", ...expected });
    expect(screen.getByText("当前值").querySelector("strong")).toHaveTextContent("92℃");
  });

  it("切换卡槽时不复用其他卡槽或主机汇总的历史", async () => {
    installFetch({ "GET /api/v1/mon/series": (c) => ({ status: 200, code: "OK", data: { points: c.query.has("slot_no") ? [{ ts: 2, value: 60 }] : [{ ts: 1, value: 92 }, { ts: 2, value: 92 }] } }) });
    await fetchSeries("accel_temp", "HOST-ISOLATION");
    const view = render(<AlertMetricChart ciId="HOST-ISOLATION" metricCode="accel_temp" />);
    await waitFor(() => expect(screen.getByText("当前值").querySelector("strong")).toHaveTextContent("92℃"));
    view.rerender(<AlertMetricChart ciId="HOST-ISOLATION" metricCode="accel_temp" slotNo={2} />);
    await waitFor(() => expect(screen.getByText("当前值").querySelector("strong")).toHaveTextContent("60℃"));
    expect(screen.getByText("区间最高").querySelector("b")).toHaveTextContent("60℃");
  });

  it("请求被拒绝时使用备用数据，重新挂载后重新请求指定卡槽", async () => {
    let rejected = true;
    installFetch({ "GET /api/v1/mon/series": () => rejected
      ? { status: 403, code: "FORBIDDEN" }
      : { status: 200, code: "OK", data: { points: [{ ts: 3, value: 92 }] } } });
    const view = render(<AlertMetricChart ciId="HOST-RECOVERY" metricCode="accel_temp" cardId="2" fallback={[{ ts: 1, value: 60 }]} />);
    await waitFor(() => expect(screen.getByText("当前值").querySelector("strong")).toHaveTextContent("60℃"));
    view.unmount();
    rejected = false;
    render(<AlertMetricChart ciId="HOST-RECOVERY" metricCode="accel_temp" cardId="2" />);
    await waitFor(() => expect(screen.getByText("当前值").querySelector("strong")).toHaveTextContent("92℃"));
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.query.get("slot_no")).toBe("2");
      expect(call.query.has("card_id")).toBe(false);
    }
  });
});
