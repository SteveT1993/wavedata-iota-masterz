import Cookies from 'js-cookie'
import * as React from "react";
import {
  Routes,
  Route,
  useLocation,
  Navigate,
  BrowserRouter,
} from "react-router-dom";
import { Provider } from "react-redux";

import DashboardLayout from "./components/DashboardLayout";
import { DBProvider } from './contextx/DBContext';
import Login from "./pages/LogIn";
import Register from "./pages/Register";
import Payment from "./pages/Payment";
import SurveyDetails from "./pages/SurveyDetails";
import Team from "./pages/Team";
import StudyDetails from "./pages/StudyDetails";
import Studies from "./pages/Study";

import ResetAll from './pages/ResetAll';
import { store } from "./services/store";

import './assets/bootstrap.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createNetworkConfig, IotaClientProvider, WalletProvider } from '@iota/dapp-kit';
import { getFullnodeUrl } from '@iota/iota-sdk/client';
import { IOTAProvider } from './contextx/IOTAContext';

const queryClient = new QueryClient();

export default function App() {
  const { networkConfig } = createNetworkConfig({
    localnet: { url: getFullnodeUrl('localnet') },
    testnet: { url: getFullnodeUrl('testnet') },
  });

  return (<>
    <QueryClientProvider client={queryClient}>
      <IotaClientProvider networks={networkConfig} defaultNetwork="testnet">
        <WalletProvider>
          <IOTAProvider>
            <Provider store={store}>

              <DBProvider>
                <BrowserRouter>
                  <Routes>
                    <Route path="/" element={<Login />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/resetall" element={<ResetAll />} />

                    <Route element={<DashboardLayout />}>
                      <Route
                        path="/studies"
                        element={
                          <RequireAuth>
                            <Studies />
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/studies/:id"
                        element={
                          <RequireAuth>
                            <StudyDetails />
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/studies/:id/survey/:id"
                        element={
                          <RequireAuth>
                            <SurveyDetails />
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/team"
                        element={
                          <RequireAuth>
                            <Team />
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/payment"
                        element={
                          <RequireAuth>
                            <Payment />
                          </RequireAuth>
                        }
                      />
                    </Route>
                  </Routes>
                </BrowserRouter >

              </DBProvider>
            </Provider>
          </IOTAProvider>
        </WalletProvider>
      </IotaClientProvider>
    </QueryClientProvider>
  </>
  );

  function RequireAuth({ children }) {
    let location = useLocation();
    if (Cookies.get("login") === "true") {
      return children;
    }
    return <Navigate to="/login" state={{ from: location }} replace />;
  }


}
