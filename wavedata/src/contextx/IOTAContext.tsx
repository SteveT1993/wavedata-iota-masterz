import React, { createContext, useContext, useEffect, useState } from 'react';
import { useWallets, useSignAndExecuteTransaction, useConnectWallet, useCurrentAccount, useIotaClient, useIotaClientQuery } from "@iota/dapp-kit";

import { Transaction, } from "@iota/iota-sdk/transactions";
import { STATE_OBJECT, MODULE, PACKAGE_ID } from "./networkConfig";

declare let window: any;

export const notFoundKey:string = "9999";
// Utility to parse a string/number to a BigNumber (IOTA uses 1e9 for MIOTA)
export function ParseBigNumber(value: string | number): number {
    // Parse to number and convert to IOTA base unit (1 MIOTA = 1e6 IOTA, but 1e9 is commonly used for Gwei-like)
    return Number(value) / 1e9;
}

// Utility to wrap a number to IOTA base unit
export function WrapBigNumber(value: string | number): number {
    // Convert to IOTA base unit
    return Number(value) * 1e9;
}

// Context for IOTA utilities (use `any` to allow flexible provider shape)
const IOTAContext = createContext<any>(null);

export const useIOTA = () => useContext(IOTAContext);

let running = false;

export const IOTAProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [Balance, setBalance] = useState("");
    const [contractState, setContractState] = useState<any>(null);

    // dApp Kit hooks (safe: this component is client-only)
    const wallets = useWallets();
    const currentAccount = useCurrentAccount();
    const connect = useConnectWallet();
    const { mutate: signAndExecute } = useSignAndExecuteTransaction();
    const [currentWalletAddress, setCurrentWalletAddress] = useState<string | null>(null);

    const client = useIotaClient();

    const { data: balanceData, refetch } = useIotaClientQuery(
        'getAllBalances',
        { owner: currentWalletAddress! },
        { enabled: !!currentWalletAddress, gcTime: 10000 }
    );
    useEffect(() => {

        if (balanceData && balanceData[0].totalBalance !== undefined) {
            setBalance(ParseBigNumber(balanceData[0].totalBalance) + " IOTA");
        } else {
            setBalance("Loading...");
        }
    }, [balanceData]);

    useEffect(() => {
        if (!running && currentWalletAddress === null) {
            running = true;
            fetchInfo();
        }
    }, [wallets, currentAccount]);
    async function fetchInfo() {
       

        if (window.localStorage.getItem("login-type") === "iota") {
            const wallet = wallets[0];
            if (wallet) {


                const result = await connect.mutateAsync({
                    wallet,
                    silent: true,
                });

                const accounts = result?.accounts ?? [];
                if (accounts && accounts.length > 0) {
                    const acct0: any = accounts[0];
                    const addr = acct0?.address ?? acct0?.bech32Address ?? JSON.stringify(acct0);
                     fetchStateData();
                    setCurrentWalletAddress(addr.toString());
                    refetch();
                    running = false;
                }

            }
        }
    }

    async function sendTransaction(tx: Transaction, functionName: string, args: any[]) {
        if (!client) throw new Error("IOTA dapp-kit client not found");

        tx.moveCall({
            target: `${PACKAGE_ID}::${MODULE}::${functionName}`,
            arguments: [tx.object(STATE_OBJECT), ...args],
        });

        return new Promise((resolve, reject) => {
            signAndExecute(
                { transaction: tx },
                {
                    onSuccess: (result) => {
                        resolve(result);
                    },
                    onError: (error) => {
                        console.error("Transaction failed", error);
                        reject(error);
                    },
                },
            );
        });

    }

    // Send native IOTA tokens to a destination address
    async function sendNative(to: string, amount: number) {
        if (!client) throw new Error("IOTA dapp-kit client not found");
        if (!currentWalletAddress) throw new Error("No wallet connected");

        const tx = new Transaction();
        try {
            const amountBase = WrapBigNumber(amount);
            const splitResults = tx.splitCoins(tx.gas, [String(amountBase)]);
            const coinToTransfer = Array.isArray(splitResults) ? splitResults[0] : splitResults;
            tx.transferObjects([coinToTransfer], to);

            return await new Promise((resolve, reject) => {
                signAndExecute({ transaction: tx }, {
                    onSuccess: (result) => resolve(result),
                    onError: (error) => reject(error),
                });
            });
        } catch (e) {
            console.error('sendNative error', e);
            throw e;
        }
    }

    async function queryEvent(digest: string, eventType: string) {
        if (!client) throw new Error("IOTA client not available");
        const tx = await client.getTransactionBlock({ digest, options: { showEvents: true } });
        return tx.events?.find(e => e.type === eventType);
    }

    // Generic devInspect wrapper to read contract/view functions by name
    async function ReadContractByQuery(query: string, args: any[] = []) {
        if (!client || !currentWalletAddress) return null;
        const tx = new Transaction();
        const mapped = (args || []).map(a => {
            if (typeof a === 'number') return tx.pure.u64(Number(a));
            if (typeof a === 'string') return tx.pure.string(a);
            return tx.pure.string(String(a));
        });
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::${query}`, arguments: [tx.object(STATE_OBJECT), ...mapped] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const val = extractDevInspectValue(result);
            console.log(val);
            return val;
        } catch (e) {
            console.error('ReadContractByQuery error', e);
            return null;
        }
    }

    // Helper to call a move entry function (sends a transaction)
    async function callMoveMethod(functionName: string, args: any[] = []) {
        if (!client) throw new Error("IOTA client not found");
        if (!currentWalletAddress) throw new Error("No wallet connected");

        const tx = new Transaction();
        const mapped = (args || []).map(a => {
            if (typeof a === 'number') return tx.pure.u64(Number(a));
            if (typeof a === 'string') return tx.pure.string(a);
            return tx.pure.string(String(a));
        });

        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::${functionName}`, arguments: [tx.object(STATE_OBJECT), ...mapped] });

        return new Promise((resolve, reject) => {
            signAndExecute({ transaction: tx }, {
                onSuccess: (result: any) => resolve(result),
                onError: (err: any) => reject(err),
            });
        });
    }

    async function fetchStateData(){
        if (!client) throw new Error("IOTA dapp-kit client not found");

        const stateData = await client.getObject({
            id: STATE_OBJECT,
            options: { showContent: true },
        });
        
        setContractState((stateData?.data?.content as any)?.fields );
    }

    function extractDevInspectValue(result: any): any {
        if (!result) return null;
        let returnValues = result.returnValues ?? result.results?.[0]?.returnValues;
        if (!returnValues) return null;
        const first = returnValues[0];
        if (first === undefined) return null;
        const valueCandidate = Array.isArray(first) && first.length > 0 ? first[0] : first;
        if (Array.isArray(valueCandidate) && valueCandidate.every((n: any) => typeof n === 'number')) {
            try {
                const numArr = valueCandidate as number[];
                if (numArr.length > 0 && numArr.length <= 8 && numArr.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
                    let value = 0n;
                    for (let i = 0; i < numArr.length; i++) {
                        value |= BigInt(numArr[i]) << (BigInt(8) * BigInt(i));
                    }
                    return value.toString();
                }

                const bytes = Uint8Array.from(numArr);
                const decoded = new TextDecoder().decode(bytes);
                const possibleStarts = [decoded.indexOf('{'), decoded.indexOf('['), decoded.indexOf('"'), decoded.indexOf('0x')]
                    .filter(i => i >= 0);
                if (possibleStarts.length > 0) {
                    const firstJsonIndex = Math.min(...possibleStarts);
                    if (!isNaN(firstJsonIndex) && firstJsonIndex >= 0) {
                        const trimmed = decoded.substring(firstJsonIndex);
                        return trimmed;
                    }
                }
                return decoded;
            } catch (e) {
                return valueCandidate;
            }
        }
        return valueCandidate;
    }

    // WaveData-specific getters (devInspect wrappers)
    async function getAllStudies() {
        if (!client || !currentWalletAddress) return [];
        console.log("test");
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::view_all_studies`, arguments: [tx.object(STATE_OBJECT)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const event = result.events?.find((e: any) => e.type === `${PACKAGE_ID}::${MODULE}::AllStudiesRetrieved`);
            if (event) return (event.parsedJson as any)?.studies || [];
            return [];
        } catch (e) {
            console.error(e);
            return [];
        }
    }

    async function getStudy(id: number) {
        if (!client || !currentWalletAddress) return null;
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_study`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const event = result.events?.find((e: any) => e.type === `${PACKAGE_ID}::${MODULE}::StudyRetrieved`);
            console.log("getStudy result", result);
            if (event) return (event.parsedJson as any) || null;
            
            const val = extractDevInspectValue(result);
            if (val) return val;
            return null;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    async function getSurvey(id: number) {
        if (!client || !currentWalletAddress) return null;
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_survey`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const event = result.events?.find((e: any) => e.type === `${PACKAGE_ID}::${MODULE}::SurveyRetrieved`);
            if (event) {
                return (event.parsedJson as any) || null;
            }
            const val = extractDevInspectValue(result);
            return val ?? null;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    async function viewAllSurveys() {
        if (!client || !currentWalletAddress) return [];
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::view_all_surveys`, arguments: [tx.object(STATE_OBJECT)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const event = result.events?.find((e: any) => e.type === `${PACKAGE_ID}::${MODULE}::AllSurveysRetrieved`);
            if (event) return (event.parsedJson as any)?.surveys || [];
            const val = extractDevInspectValue(result);
            if (!val) return [];
            if (Array.isArray(val)) return val;
            if (typeof val === 'string') {
                try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed; } catch (e) {}
            }
            return [];
        } catch (e) {
            console.error(e);
            return [];
        }
    }

    async function viewAllCategories() {
        if (!client || !currentWalletAddress) return [];
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::view_all_categories`, arguments: [tx.object(STATE_OBJECT)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const event = result.events?.find((e: any) => e.type === `${PACKAGE_ID}::${MODULE}::AllCategoriesRetrieved`);
            if (event) return (event.parsedJson as any)?.categories || [];
            const val = extractDevInspectValue(result);
            if (!val) return [];
            if (Array.isArray(val)) return val;
            if (typeof val === 'string') {
                try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed; } catch (e) {}
            }
            return [];
        } catch (e) {
            console.error(e);
            return [];
        }
    }

    async function getSections(surveyId: number) {
        if (!client || !currentWalletAddress) return "";
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_sections`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(surveyId)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const event = result.events?.find((e: any) => e.type === `${PACKAGE_ID}::${MODULE}::SectionsRetrieved`);
            if (event) return (event.parsedJson as any)?.sections || "";
            const val = extractDevInspectValue(result);
            if (val === null || val === undefined) return "";
            // If the contract returns a JSON string, parse it.
            if (typeof val === 'string') {
                try {
                    const parsed = JSON.parse(val);
                    return parsed;
                } catch (e) {
                    // not JSON, return raw string
                    return val;
                }
            }
            return val;
        } catch (e) {
            console.error(e);
            return "";
        }
    }

    // Helper to create a category (calls move entry function)
    async function createCategory(name: string, imagelink: string) {
        if (!client || !currentWalletAddress) throw new Error('client or wallet not ready');
        // callMoveMethod will wrap argument mapping and transaction execution
        return callMoveMethod('create_survey_category', [name, imagelink]);
    }

    // Helper to save sections for a survey (expects surveyId and sections object/array)
    async function saveSections(surveyId: number, sections: any) {
        if (!client || !currentWalletAddress) throw new Error('client or wallet not ready');
        // Ensure surveyId is passed as a numeric string and sections is serialized to a string
        const sid = Number(surveyId);
        const payload = typeof sections === 'string' ? sections : JSON.stringify(sections || []);
        // callMoveMethod expects string arguments representing the Move types; pass surveyId as stringified number
        return callMoveMethod('create_or_save_sections', [(sid), String(payload)]);
    }

    async function getAllSurveysIdByStudy(id: number) {
        if (!client || !currentWalletAddress) return [];
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_all_surveys_id_by_study`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const val = extractDevInspectValue(result);
            if (Array.isArray(val)) return val.map((x: any) => Number(x));
            if (typeof val === 'string') {
                try { const parsed = JSON.parse(val); if (Array.isArray(parsed)) return parsed.map((x:any)=>Number(x)); } catch (e) {}
            }
            return [];
        } catch (e) {
            console.error(e);
            return [];
        }
    }

    async function getUserDetails(id: number) {
        if (!client || !currentWalletAddress) return null;
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_user_details`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(id)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const val = extractDevInspectValue(result);
            return val;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    async function getOngoingStudy(userId: number) {
        if (!client || !currentWalletAddress) return notFoundKey;
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_ongoing_study`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(userId)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const val = extractDevInspectValue(result);
            return Number(val ?? notFoundKey);
        } catch (e) {
            console.error(e);
            return notFoundKey;
        }
    }

    async function getAllCompletedSurveysIdByUser(userId: number) {
        if (!client || !currentWalletAddress) return [];
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_all_completed_surveys_id_by_user`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(userId)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const val = extractDevInspectValue(result);
            if (Array.isArray(val)) return val.map((x:any)=>Number(x));
            return [];
        } catch (e) {
            console.error(e);
            return [];
        }
    }

    async function getCompletedInformedConsentId(userId: number, studyId: number) {
        if (!client || !currentWalletAddress) return notFoundKey;
        const tx = new Transaction();
        tx.moveCall({ target: `${PACKAGE_ID}::${MODULE}::get_completed_informed_consent_id`, arguments: [tx.object(STATE_OBJECT), tx.pure.u64(userId), tx.pure.u64(studyId)] });
        try {
            const result = await client.devInspectTransactionBlock({ transactionBlock: tx, sender: currentWalletAddress });
            const val = extractDevInspectValue(result);
            return Number(val ?? notFoundKey);
        } catch (e) {
            console.error(e);
            return notFoundKey;
        }
    }

    // Expose compatibility globals used across the app
    try {
        // eslint-disable-next-line no-undef
        window.ParseBigNum = ParseBigNumber;
        // eslint-disable-next-line no-undef
        window.WrapBigNum = WrapBigNumber;
    } catch (e) {}

    return <IOTAContext.Provider value={{
        getAllStudies,
        getStudy,
        getSurvey,
        contractState,
        notFoundKey,
        viewAllSurveys,
        viewAllCategories,
        getAllSurveysIdByStudy,
        getUserDetails,
        getOngoingStudy,
        getAllCompletedSurveysIdByUser,
        getCompletedInformedConsentId,
        getSections,
        ReadContractByQuery,
        callMoveMethod,
        createCategory,
        saveSections,
        ParseBigNumber,
        WrapBigNumber,
        Balance,
        currentWalletAddress: currentWalletAddress || "",
        sendTransaction,
        sendNative,
        queryEvent,
        sleep: (ms:number)=> new Promise((r)=>setTimeout(r,ms)),
        contract: client,
        PACKAGE_ID,
        STATE_OBJECT,
        MODULE
    }}>
        {children}
    </IOTAContext.Provider>
};
