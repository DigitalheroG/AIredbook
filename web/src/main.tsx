import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App'
import { useAuthStore } from './store/useAuthStore'
import './index.css'

// Initialize auth state from localStorage
useAuthStore.getState().init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#E42313',
          colorLink: '#E42313',
          borderRadius: 4,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif',
        },
        components: {
          Menu: {
            itemSelectedBg: '#FFF0EE',
            itemSelectedColor: '#E42313',
            groupTitleColor: '#B0B0B0',
            groupTitleFontSize: 11,
          },
          Layout: {
            siderBg: '#FFFFFF',
            headerBg: '#FFFFFF',
          },
        },
      }}
    >
      <App />
    </ConfigProvider>
  </StrictMode>,
)
