import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
const problem={id:'p',slug:'sum',title:'Tổng thử',difficulty:'easy',allowedLanguages:['python'],timeLimitMs:1000,memoryLimitKb:262144,statementMd:'Đề công khai',samples:[{order:1,input:'1 2',expectedOutput:'3'}]}
const result={id:'s',problemSlug:'sum',language:'python',status:'accepted',score:100,maxTimeMs:5,maxMemoryKb:1024,testResults:[{order:1,verdict:'accepted',timeMs:5,memoryKb:1024}]}
function serve(expired=false){
 const spy=vi.fn<typeof fetch>(async(url)=>{
 const path=String(url)
 let body:unknown={};let status=200
 if(path.endsWith('/auth/login')) body={accessToken:'synthetic-test-token'}
 else if(path.endsWith('/problems?page=1')){body=expired?{}:{data:[problem],meta:{page:1,pageSize:20,total:1}};if(expired)status=401}
 else if(path.endsWith('/problems/sum'))body=problem
 else if(path.endsWith('/submissions?page=1'))body={data:[result],meta:{page:1,pageSize:20,total:1}}
 else if(path.endsWith('/submissions/s'))body=result
 else if(path.endsWith('/submissions')){status=202;body={id:'s'}}
 else throw new Error('Unexpected test request')
 return new Response(JSON.stringify(body),{status})
 });vi.stubGlobal('fetch',spy);return spy
}
async function login(){const user=userEvent.setup();await user.type(screen.getByLabelText('Email'),'student@example.invalid');await user.type(screen.getByLabelText('Mật khẩu'),'synthetic-password');await user.click(screen.getByRole('button',{name:'Đăng nhập'}));return user}
it('renders real-contract login/problem/submit/result/history/logout states',async()=>{
 const spy=serve();render(<App/>);const user=await login()
 await user.click(await screen.findByRole('button',{name:'Tổng thử · Dễ'}))
 expect(await screen.findByText('Đề công khai')).toBeVisible()
 await user.type(screen.getByLabelText('Mã nguồn'),'print(3)')
 await user.click(screen.getByRole('button',{name:'Nộp bài'}))
 expect(await screen.findByText('Kết quả: Đúng')).toBeVisible()
 await user.click(screen.getByRole('button',{name:'Lịch sử'}))
 expect(await screen.findByRole('button',{name:'sum · Python · Đúng'})).toBeVisible()
 await user.click(screen.getByRole('button',{name:'Đăng xuất'}))
 expect(screen.getByRole('heading',{name:'Đăng nhập'})).toBeVisible()
 expect(screen.queryByText('Kết quả: Đúng')).not.toBeInTheDocument()
 expect(spy.mock.calls.filter(c=>String(c[0]).endsWith('/submissions'))).toHaveLength(1)
})
it('clears the authenticated view when API rejects an expired session',async()=>{
 serve(true);render(<App/>);await login()
 await waitFor(()=>expect(screen.getByRole('heading',{name:'Đăng nhập'})).toBeVisible())
 expect(screen.getByRole('alert')).toHaveTextContent('Phiên đã hết hạn')
 expect(screen.queryByRole('button',{name:'Lịch sử'})).not.toBeInTheDocument()
})
it('reports rejected credentials as a login error, not an expired session',async()=>{
 vi.stubGlobal('fetch',vi.fn<typeof fetch>(async()=>new Response(JSON.stringify({error:{code:'UNAUTHENTICATED',message:'Email hoặc mật khẩu không đúng'}}),{status:401})))
 render(<App/>);await login()
 expect(await screen.findByRole('alert')).toHaveTextContent('Email hoặc mật khẩu không đúng')
 expect(screen.getByRole('alert')).not.toHaveTextContent('hết hạn')
 expect(screen.getByRole('heading',{name:'Đăng nhập'})).toBeVisible()
})
it('shows a Vietnamese message when the API cannot be reached',async()=>{
 vi.stubGlobal('fetch',vi.fn<typeof fetch>(async()=>{throw new TypeError('Failed to fetch')}))
 render(<App/>);await login()
 expect(await screen.findByRole('alert')).toHaveTextContent('Không thể kết nối tới máy chủ')
 expect(screen.getByRole('alert')).not.toHaveTextContent('Failed to fetch')
})
it('brings opened problem and result into view and starts the next session on the problem list',async()=>{
 const scroll=vi.fn();Element.prototype.scrollIntoView=scroll
 serve();render(<App/>);const user=await login()
 await user.click(await screen.findByRole('button',{name:'Tổng thử · Dễ'}))
 const heading=await screen.findByRole('heading',{name:'Tổng thử',level:2})
 await waitFor(()=>expect(heading).toHaveFocus())
 expect(scroll.mock.contexts).toContain(heading)
 expect(screen.getByRole('option',{name:'Python'})).toHaveValue('python')
 await user.click(screen.getByRole('button',{name:'Lịch sử'}))
 await user.click(await screen.findByRole('button',{name:'sum · Python · Đúng'}))
 const panel=(await screen.findByText('Kết quả: Đúng')).closest('section')
 await waitFor(()=>expect(scroll.mock.contexts).toContain(panel))
 await user.click(screen.getByRole('button',{name:'Đăng xuất'}))
 await user.clear(screen.getByLabelText('Email'))
 await login()
 expect(await screen.findByRole('heading',{name:'Bài tập',level:1})).toBeVisible()
})
