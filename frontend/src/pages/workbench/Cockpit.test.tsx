import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Cockpit from "./Cockpit";
import { ApiError, api } from "../../api/client";
import { runtimeError } from "./runtimeError";
import Cockpits from "../bi/Cockpits";

vi.mock("../bi/common", async importOriginal => {
 const actual = await importOriginal<typeof import("../bi/common")>();
 return {...actual, useUser:()=>({admin:false,has:()=>false}), useAct:()=>({run:vi.fn(),busy:false})};
});

afterEach(() => vi.restoreAllMocks());
it("404 中文空态与重试", async () => {
 const get = vi.spyOn(api, "get").mockRejectedValue(new ApiError(404,"NOT_FOUND","NOT_FOUND",[]));
 const {container} = render(<Cockpit/>);
 expect(await screen.findByText("运行数据暂未接入")).toBeInTheDocument();
 expect(screen.getByTestId("cockpit")).toHaveClass("cockpit");
 expect(screen.getByText("告警趋势")).toBeInTheDocument();
 expect(container.textContent).not.toMatch(/NOT_FOUND|加载失败/);
 await userEvent.click(screen.getByRole("button",{name:"重新加载"}));
 expect(get).toHaveBeenCalledTimes(2);
});
it.each([[401,"登录状态已失效，请重新登录"],[403,"当前账号无查看权限"],[500,"运行数据暂不可用，请稍后重新加载"]])("错误 %s 使用中文", (status,text) => {
 expect(runtimeError(new ApiError(status,"ERROR","English exception",[]))).toBe(text);
});
it("网络异常使用中文",()=>expect(runtimeError(new TypeError("Failed to fetch"))).toBe("暂时无法连接服务，请检查网络后重新加载"));
it("演示舱列表 404 不泄漏后端错误码", async()=>{
 vi.spyOn(api,"get").mockRejectedValue(new ApiError(404,"NOT_FOUND","NOT_FOUND",[]));
 const {container}=render(<Cockpits/>);
 expect(await screen.findByText("运行数据暂未接入")).toBeInTheDocument();
 expect(container.textContent).not.toMatch(/NOT_FOUND|加载失败/);
});
