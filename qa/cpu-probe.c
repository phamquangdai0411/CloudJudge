#include <stdio.h>
int main(){unsigned long long n;scanf("%llu",&n);volatile unsigned long long x=1;for(unsigned long long i=0;i<n;i++)x=x*1664525+1013904223;puts("OK");}