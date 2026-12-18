// Linux loopback sockets. IDF's callbacks are invoked in its v5.5.5 order.
#include <dirent.h>
#include <fcntl.h>
#include <errno.h>

static int fd_count(void)
{
    DIR *d=opendir("/proc/self/fd");
    assert(d);
    int n=0;
    while (readdir(d)) n++;
    closedir(d);
    return n;
}

static int test_sessions(void)
{
    int initial=fd_count();
    int listener=socket(AF_INET,SOCK_STREAM,0);
    struct sockaddr_in addr={.sin_family=AF_INET,.sin_addr.s_addr=inet_addr("127.0.0.1")};
    socklen_t len=sizeof(addr);
    assert(listener>=0 && bind(listener,(void*)&addr,len)==0);
    assert(getsockname(listener,(void*)&addr,&len)==0 && listen(listener,7)==0);
    local_ip="127.0.0.1";
    for (int round=0;round<100;round++) {
        int client[7],fd[7];
        for (int i=0;i<7;i++) {
            struct sockaddr_in source={.sin_family=AF_INET,.sin_addr.s_addr=inet_addr(
                i==0 ? "127.0.0.1" : "127.0.0.2")};
            client[i]=socket(AF_INET,SOCK_STREAM,0);
            assert(client[i]>=0 && bind(client[i],(void*)&source,sizeof(source))==0);
            assert(connect(client[i],(void*)&addr,len)==0);
            fd[i]=accept(listener,NULL,NULL);
            assert(fd[i]>=0);
            assert(lan_only(NULL,fd[i])==(i ? ESP_OK : ESP_FAIL));
        }
        // On failure sess_delete must leave the fd to the IDF accept loop.
        close_client(NULL,fd[0]);
        assert(fcntl(fd[0],F_GETFD)>=0);
        assert(close(fd[0])==0 && close(client[0])==0);
        for (int i=1;i<7;i++) {
            mock_us=100;
            char byte;
            assert(write(client[i],"x",1)==1 && receive(NULL,fd[i],&byte,1,0)==1);
            assert(write(client[i],"y",1)==1);
            mock_us+=2500001;
            assert(receive(NULL,fd[i],&byte,1,0)==HTTPD_SOCK_ERR_FAIL);
            assert(transmit(NULL,fd[i],"z",1,0)==1 && read(client[i],&byte,1)==1);
            mock_us+=2500001;
            assert(transmit(NULL,fd[i],"z",1,0)==HTTPD_SOCK_ERR_FAIL);
            close_client(NULL,fd[i]);
            assert(fcntl(fd[i],F_GETFD)==-1 && errno==EBADF);
            assert(close(client[i])==0);
        }
        assert(fd_count()==initial+1);
    }
    assert(close(listener)==0 && fd_count()==initial);
    puts("Linux sockets: 100 batches of 7, admission, close ownership, timed I/O and FD count passed");
    return 0;
}
