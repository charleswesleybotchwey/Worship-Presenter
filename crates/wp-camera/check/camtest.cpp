// receiver: finds the camera like Zoom does, connects a grabber, checks pictures. sender: loads the DLL
#include <windows.h>
#include <dshow.h>
#include <initguid.h>
#include <cstdio>
#include <vector>
#include <cstring>
DEFINE_GUID(CLSID_SampleGrabber,0xC1F400A0,0x3F08,0x11D3,0x9F,0x0B,0x00,0x60,0x08,0x03,0x9E,0x37);
DEFINE_GUID(IID_ISampleGrabber,0x6B652FFF,0x11FE,0x4FCE,0x92,0xAD,0x02,0x66,0xB5,0xD7,0xC7,0x8F);
DEFINE_GUID(CLSID_NullRenderer,0xC1F400A4,0x3F08,0x11D3,0x9F,0x0B,0x00,0x60,0x08,0x03,0x9E,0x37);
struct ISampleGrabberCB;
struct ISampleGrabber:IUnknown{virtual HRESULT __stdcall SetOneShot(BOOL)=0;virtual HRESULT __stdcall SetMediaType(const AM_MEDIA_TYPE*)=0;virtual HRESULT __stdcall GetConnectedMediaType(AM_MEDIA_TYPE*)=0;virtual HRESULT __stdcall SetBufferSamples(BOOL)=0;virtual HRESULT __stdcall GetCurrentBuffer(long*,long*)=0;virtual HRESULT __stdcall GetCurrentSample(IMediaSample**)=0;virtual HRESULT __stdcall SetCallback(ISampleGrabberCB*,long)=0;};
#define CK(x) do{HRESULT h=(x);if(FAILED(h)){printf("FAIL %s %08lx\n",#x,h);return 1;}}while(0)
int main(int c,char**v){
 CoInitialize(0);
 if(c>2&&!strcmp(v[1],"send")){HMODULE m=LoadLibraryA(v[2]);if(!m){printf("no dll %lu\n",GetLastError());return 1;}
  auto mk=(void*(*)(int,int,float))GetProcAddress(m,"scCreateCamera");auto snd=(void(*)(void*,const void*))GetProcAddress(m,"scSendFrame");auto con=(bool(*)(void*))GetProcAddress(m,"scIsConnected");auto del=(void(*)(void*))GetProcAddress(m,"scDeleteCamera");
  void*cam=mk(1280,720,30);if(!cam){printf("no camera\n");return 1;}
  std::vector<unsigned char>b(1280*720*3);int secs=atoi(v[3]);DWORD t=GetTickCount();int n=0;bool was=false;
  for(size_t i=0;i<b.size();i+=3){int y=i/3/1280;b[i]=y<360?200:10;b[i+1]=100;b[i+2]=50;}
  while(GetTickCount()-t<(DWORD)secs*1000){snd(cam,b.data());n++;bool k=con(cam);if(k!=was){printf("connected=%d after %d frames\n",k,n);was=k;fflush(stdout);}}
  printf("sent %d in %d s\n",n,secs);del(cam);return 0;}
 ICreateDevEnum*de;CK(CoCreateInstance(CLSID_SystemDeviceEnum,0,CLSCTX_INPROC_SERVER,IID_ICreateDevEnum,(void**)&de));
 IEnumMoniker*em=0;HRESULT h=de->CreateClassEnumerator(CLSID_VideoInputDeviceCategory,&em,0);if(h!=S_OK){printf("no cameras\n");return 1;}
 IMoniker*mk;IBaseFilter*cam=0;while(em->Next(1,&mk,0)==S_OK){IPropertyBag*pb;CK(mk->BindToStorage(0,0,IID_IPropertyBag,(void**)&pb));VARIANT n;VariantInit(&n);pb->Read(L"FriendlyName",&n,0);printf("camera: %ls\n",n.bstrVal);if(!wcscmp(n.bstrVal,L"Worship Presenter Camera"))CK(mk->BindToObject(0,0,IID_IBaseFilter,(void**)&cam));}
 if(!cam)return 1;
 IGraphBuilder*g;CK(CoCreateInstance(CLSID_FilterGraph,0,CLSCTX_INPROC_SERVER,IID_IGraphBuilder,(void**)&g));CK(g->AddFilter(cam,L"cam"));
 IBaseFilter*gf,*nr;CK(CoCreateInstance(CLSID_SampleGrabber,0,CLSCTX_INPROC_SERVER,IID_IBaseFilter,(void**)&gf));CK(CoCreateInstance(CLSID_NullRenderer,0,CLSCTX_INPROC_SERVER,IID_IBaseFilter,(void**)&nr));g->AddFilter(gf,L"g");g->AddFilter(nr,L"n");
 ISampleGrabber*sg;CK(gf->QueryInterface(IID_ISampleGrabber,(void**)&sg));sg->SetBufferSamples(TRUE);
 auto pin=[&](IBaseFilter*f,PIN_DIRECTION d)->IPin*{IEnumPins*e;f->EnumPins(&e);IPin*p;while(e->Next(1,&p,0)==S_OK){PIN_DIRECTION x;p->QueryDirection(&x);if(x==d)return p;}return 0;};
 IPin*out=pin(cam,PINDIR_OUTPUT);IAMStreamConfig*sc;CK(out->QueryInterface(IID_IAMStreamConfig,(void**)&sc));AM_MEDIA_TYPE*mt;CK(sc->GetFormat(&mt));auto*vi=(VIDEOINFOHEADER*)mt->pbFormat;printf("format %ldx%ld at %.1f\n",vi->bmiHeader.biWidth,vi->bmiHeader.biHeight,1e7/vi->AvgTimePerFrame);
 CK(g->ConnectDirect(out,pin(gf,PINDIR_INPUT),0));CK(g->ConnectDirect(pin(gf,PINDIR_OUTPUT),pin(nr,PINDIR_INPUT),0));
 IMediaControl*mc;g->QueryInterface(IID_IMediaControl,(void**)&mc);CK(mc->Run());
 int secs=c>2?atoi(v[2]):3;for(int i=0;i<secs;i++){Sleep(1000);long n=0;sg->GetCurrentBuffer(&n,0);if(!n){printf("%d: no picture yet\n",i);continue;}std::vector<long>b(n/4+1);sg->GetCurrentBuffer(&n,b.data());auto*p=(unsigned char*)b.data();
  // bottom-up: the last row in memory is the top of the picture
  auto*top=p+(size_t)3*1280*719;printf("%d: %ld bytes, top %d,%d,%d bottom %d,%d,%d\n",i,n,top[0],top[1],top[2],p[0],p[1],p[2]);fflush(stdout);}
 mc->Stop();printf("done\n");return 0;}
